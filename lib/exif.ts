// JPG 파일 안에 기록된 "찍은 시각"을 읽는다. 외부 도구 없이 필요한 값만 찾는다.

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

/** 찍은 시각을 돌려준다. 기록이 없거나 읽을 수 없으면 null. */
export function readTakenTime(buffer: ArrayBuffer): number | null {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      const size = view.getUint16(offset + 2);
      const isExif =
        marker === 0xffe1 && readAscii(view, offset + 4, 4) === "Exif";
      if (!isExif) {
        offset += 2 + size;
        continue;
      }

      const tiff = offset + 10;
      const little = view.getUint16(tiff) === 0x4949;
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
    return null;
  } catch {
    return null;
  }
}
