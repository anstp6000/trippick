// JPG, HEIC 파일 안에 기록된 "찍은 시각"을 읽는다. 외부 도구 없이 필요한 값만 찾는다.

const TAG_EXIF_IFD = 0x8769;
const TAG_DATE_TIME = 0x0132;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_DATE_TIME_DIGITIZED = 0x9004;

function parseExifDate(text: string): number | null {
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  if (year < 1990 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const time = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isNaN(time) ? null : time;
}

function readAscii(view: DataView, start: number, length: number): string {
  let text = "";
  for (let index = 0; index < length; index += 1) {
    const code = view.getUint8(start + index);
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text;
}

/** 표 하나(IFD)에서 원하는 번호의 값을 찾는다. */
function readIfd(
  view: DataView,
  tiff: number,
  start: number,
  little: boolean,
): Map<number, number | string> {
  const found = new Map<number, number | string>();
  const count = view.getUint16(start, little);
  for (let index = 0; index < count; index += 1) {
    const entry = start + 2 + index * 12;
    const tag = view.getUint16(entry, little);
    if (tag === TAG_EXIF_IFD) {
      found.set(tag, view.getUint32(entry + 8, little));
    } else if (
      tag === TAG_DATE_TIME ||
      tag === TAG_DATE_TIME_ORIGINAL ||
      tag === TAG_DATE_TIME_DIGITIZED
    ) {
      const length = view.getUint32(entry + 4, little);
      const offset = tiff + view.getUint32(entry + 8, little);
      found.set(tag, readAscii(view, offset, length));
    }
  }
  return found;
}

/** 찍은 시각이 적힌 기록(TIFF)의 시작 자리를 받아 시각을 읽는다. */
function readFromTiff(view: DataView, tiff: number): number | null {
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const little = order === 0x4949;
  const first = readIfd(view, tiff, tiff + view.getUint32(tiff + 4, little), little);
  const exifOffset = first.get(TAG_EXIF_IFD);
  const detail =
    typeof exifOffset === "number"
      ? readIfd(view, tiff, tiff + exifOffset, little)
      : new Map<number, number | string>();

  for (const value of [
    detail.get(TAG_DATE_TIME_ORIGINAL),
    detail.get(TAG_DATE_TIME_DIGITIZED),
    first.get(TAG_DATE_TIME),
  ]) {
    if (typeof value === "string") {
      const time = parseExifDate(value);
      if (time !== null) return time;
    }
  }
  return null;
}

function readJpeg(view: DataView): number | null {
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
    const size = view.getUint16(offset + 2);
    const isExif = marker === 0xffe1 && readAscii(view, offset + 4, 4) === "Exif";
    if (!isExif) {
      offset += 2 + size;
      continue;
    }
    return readFromTiff(view, offset + 10);
  }
  return null;
}

type Box = { start: number; end: number };

/** HEIC 파일은 상자 안에 상자가 든 모양이다. start와 end 사이에서 이름이 type인 상자의 속을 찾는다. */
function findBox(view: DataView, start: number, end: number, type: string): Box | null {
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let header = 8;
    if (size === 1) {
      size = view.getUint32(offset + 8) * 2 ** 32 + view.getUint32(offset + 12);
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header) return null;
    if (readAscii(view, offset + 4, 4) === type) {
      return { start: offset + header, end: Math.min(end, offset + size) };
    }
    offset += size;
  }
  return null;
}

function readSized(view: DataView, at: number, size: number): number {
  if (size === 4) return view.getUint32(at);
  if (size === 8) return view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4);
  return 0;
}

/** HEIC 안의 항목 목록에서 종류가 "Exif"인 항목의 번호를 찾는다. */
function findExifItem(view: DataView, list: Box): number | null {
  const version = view.getUint8(list.start);
  let offset = list.start + (version === 0 ? 6 : 8);
  while (offset + 8 <= list.end) {
    const size = view.getUint32(offset);
    if (size < 8) return null;
    if (readAscii(view, offset + 4, 4) === "infe") {
      const entryVersion = view.getUint8(offset + 8);
      if (entryVersion >= 2) {
        const wide = entryVersion >= 3;
        const id = wide ? view.getUint32(offset + 12) : view.getUint16(offset + 12);
        const kind = readAscii(view, offset + (wide ? 18 : 16), 4);
        if (kind === "Exif") return id;
      }
    }
    offset += size;
  }
  return null;
}

/** HEIC 안의 자리 목록에서 그 항목이 파일의 어디에 있는지 찾는다. */
function findItemPlace(view: DataView, places: Box, wanted: number): number | null {
  const version = view.getUint8(places.start);
  const sizes = view.getUint8(places.start + 4);
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 15;
  const more = view.getUint8(places.start + 5);
  const baseSize = more >> 4;
  const indexSize = version === 1 || version === 2 ? more & 15 : 0;
  let offset = places.start + 6;
  const count = version < 2 ? view.getUint16(offset) : view.getUint32(offset);
  offset += version < 2 ? 2 : 4;
  for (let index = 0; index < count; index += 1) {
    const id = version < 2 ? view.getUint16(offset) : view.getUint32(offset);
    offset += version < 2 ? 2 : 4;
    let method = 0;
    if (version === 1 || version === 2) {
      method = view.getUint16(offset) & 15;
      offset += 2;
    }
    offset += 2;
    const base = readSized(view, offset, baseSize);
    offset += baseSize;
    const extents = view.getUint16(offset);
    offset += 2;
    let firstExtent: number | null = null;
    for (let extent = 0; extent < extents; extent += 1) {
      offset += indexSize;
      if (extent === 0) firstExtent = readSized(view, offset, offsetSize);
      offset += offsetSize + lengthSize;
    }
    if (id === wanted) return method === 0 && firstExtent !== null ? base + firstExtent : null;
  }
  return null;
}

function readHeic(view: DataView): number | null {
  const meta = findBox(view, 0, view.byteLength, "meta");
  if (!meta) return null;
  const inside = { start: meta.start + 4, end: meta.end };
  const list = findBox(view, inside.start, inside.end, "iinf");
  const places = findBox(view, inside.start, inside.end, "iloc");
  if (!list || !places) return null;
  const item = findExifItem(view, list);
  if (item === null) return null;
  const place = findItemPlace(view, places, item);
  if (place === null) return null;
  // 항목의 처음 4바이트는 찍은 시각 기록이 몇 바이트 뒤에서 시작하는지 알려 준다.
  return readFromTiff(view, place + 4 + view.getUint32(place));
}

/** 찍은 시각을 돌려준다. 기록이 없거나 읽을 수 없으면 null. */
export function readTakenTime(buffer: ArrayBuffer): number | null {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 12) return null;
    if (view.getUint16(0) === 0xffd8) return readJpeg(view);
    if (readAscii(view, 4, 4) === "ftyp") return readHeic(view);
    return null;
  } catch {
    return null;
  }
}
