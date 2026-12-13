// 고른 사진을 zip 한 파일로 묶는다. 사진은 다시 압축하지 않고 원래 파일 그대로 넣는다. (지킬 것 3, D13)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** 파일이 깨지지 않았는지 확인하는 값 */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(time: number): { date: number; clock: number } {
  const d = new Date(time);
  const year = Math.max(1980, d.getFullYear());
  return {
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    clock: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}

/** 이름이 겹치면 뒤에 번호를 붙인다. 예: IMG_0001 (2).jpg */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    let number = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${number})${extension}`;
      number += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** zip 형식이 다룰 수 있는 크기 (4GB) */
const MAX_BYTES = 0xffffffff;

export class ZipTooLargeError extends Error {}

export async function makeZip(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const names = uniqueNames(files.map((file) => file.name));
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const name = encoder.encode(names[index]);
    const crc = crc32(new Uint8Array(await file.arrayBuffer()));
    const { date, clock } = dosTime(file.lastModified);
    if (offset + file.size + name.length + 30 > MAX_BYTES - 1024 * 1024) {
      throw new ZipTooLargeError("zip 한 파일에 담기에는 사진이 너무 커요");
    }

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true); // 파일 이름은 UTF-8
    localView.setUint16(8, 0, true); // 압축하지 않음
    localView.setUint16(10, clock, true);
    localView.setUint16(12, date, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, file.size, true);
    localView.setUint32(22, file.size, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint16(8, 0x0800, true);
    entryView.setUint16(10, 0, true);
    entryView.setUint16(12, clock, true);
    entryView.setUint16(14, date, true);
    entryView.setUint32(16, crc, true);
    entryView.setUint32(20, file.size, true);
    entryView.setUint32(24, file.size, true);
    entryView.setUint16(28, name.length, true);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);

    parts.push(local, file);
    central.push(entry);
    offset += local.length + file.size;
    onProgress?.(index + 1, files.length);
  }

  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
