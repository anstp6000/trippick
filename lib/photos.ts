// 사진을 브라우저 안에서만 읽는다. 서버로 보내는 코드는 이 파일에 없다. (지킬 것 1, D2)

import { readTakenTime } from "@/lib/exif";

export type Photo = {
  /** 파일 내용으로 만든 지문. 내용이 1바이트도 다르지 않으면 같은 값이 나온다. (D7) */
  id: string;
  /** 사용자가 넣은 원래 파일. 내려받을 때 그대로 쓴다. */
  file: File;
  name: string;
  /** 화면에 보여 줄 작은 그림 주소 */
  thumbUrl: string;
  width: number;
  height: number;
  /** 찍은 시각 (D9) */
  takenAt: number;
  /** 사진에 찍은 시각 기록이 없어서 파일이 바뀐 시각을 대신 썼으면 true */
  timeEstimated: boolean;
  /** 밝기 무늬 64칸. 32칸씩 두 숫자에 나눠 담는다. (D10) */
  patternHigh: number;
  patternLow: number;
  /** 선명한 정도. 클수록 또렷하다. (D11) */
  sharpness: number;
};

export type ReadResult = {
  photos: Photo[];
  /** 같은 사진이라서 한 장으로 모은 장수 */
  duplicateCount: number;
  /** 브라우저가 열지 못해 건너뛴 장수 (D5) */
  unreadableCount: number;
  /** 그중 아이폰 HEIC 사진 장수. 크롬 같은 브라우저는 이 형식을 열지 못한다. */
  heicCount: number;
};

/** 사진 파일인지 본다. 윈도우에서는 HEIC 파일의 종류가 비어 있어 이름도 같이 본다. */
export function isPhotoFile(file: File): boolean {
  return (
    file.type.startsWith("image/") ||
    /\.(jpe?g|png|heic|heif|webp|gif|avif|bmp)$/i.test(file.name)
  );
}

/** 한 번에 넣을 수 있는 장수 (D6) */
export const MAX_PHOTOS = 3000;

const THUMB_SIZE = 320;
/** 동시에 읽는 장수. 폰에서도 버틸 만큼만. */
const WORKERS = 4;

async function fingerprint(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** 찍은 시간 순으로 놓는다. 시각이 같으면 파일 이름 순. */
export function sortByTime(photos: Photo[]): Photo[] {
  return [...photos].sort(
    (a, b) => a.takenAt - b.takenAt || a.name.localeCompare(b.name),
  );
}

/** 작은 그림의 점들을 밝기 값으로 바꾼다. */
function toGray(image: ImageData): Float32Array {
  const gray = new Float32Array(image.width * image.height);
  const { data } = image;
  for (let index = 0; index < gray.length; index += 1) {
    const at = index * 4;
    gray[index] = data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
  }
  return gray;
}

/**
 * 밝기 무늬 64칸을 만든다. 그림을 가로 9칸, 세로 8칸으로 나눠 평균 밝기를 구하고
 * 옆 칸보다 밝은지 어두운지를 한 칸씩 적는다. 비슷한 사진은 무늬가 거의 같다.
 */
function makePattern(
  gray: Float32Array,
  width: number,
  height: number,
): { patternHigh: number; patternLow: number } {
  const columns = 9;
  const rows = 8;
  const sums = new Float64Array(columns * rows);
  const counts = new Uint32Array(columns * rows);
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x += 1) {
      const column = Math.min(columns - 1, Math.floor((x * columns) / width));
      sums[row * columns + column] += gray[y * width + x];
      counts[row * columns + column] += 1;
    }
  }
  let patternHigh = 0;
  let patternLow = 0;
  let bit = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const left = sums[row * columns + column] / Math.max(1, counts[row * columns + column]);
      const right =
        sums[row * columns + column + 1] / Math.max(1, counts[row * columns + column + 1]);
      if (left > right) {
        if (bit < 32) patternHigh = (patternHigh | (1 << bit)) >>> 0;
        else patternLow = (patternLow | (1 << (bit - 32))) >>> 0;
      }
      bit += 1;
    }
  }
  return { patternHigh, patternLow };
}

/** 선명한 정도를 잰다. 이웃한 점과 밝기 차이가 클수록 또렷한 사진이다. */
function measureSharpness(gray: Float32Array, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x;
      const edge =
        gray[at - 1] + gray[at + 1] + gray[at - width] + gray[at + width] - 4 * gray[at];
      sum += edge;
      sumSquares += edge * edge;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

type Looked = Pick<
  Photo,
  "thumbUrl" | "width" | "height" | "patternHigh" | "patternLow" | "sharpness"
>;

/** 사진을 한 번 열어 작은 그림, 밝기 무늬, 선명한 정도를 함께 만든다. */
async function lookAt(file: File): Promise<Looked> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("canvas를 쓸 수 없어요");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const gray = toGray(context.getImageData(0, 0, canvas.width, canvas.height));
    const pattern = makePattern(gray, canvas.width, canvas.height);
    const sharpness = measureSharpness(gray, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.8),
    );
    if (!blob) throw new Error("작은 그림을 만들지 못했어요");
    return { thumbUrl: URL.createObjectURL(blob), width, height, ...pattern, sharpness };
  } finally {
    bitmap.close();
  }
}

/**
 * 고른 파일을 읽어 같은 사진은 한 장만 남기고 작은 그림을 만든다.
 * knownIds: 이미 넣은 사진의 지문. 같은 지문이면 먼저 넣은 것만 남긴다.
 */
export async function readPhotos(
  files: File[],
  knownIds: ReadonlySet<string>,
  onProgress: (done: number, total: number) => void,
): Promise<ReadResult> {
  const seen = new Set(knownIds);
  const photos: Photo[] = [];
  let duplicateCount = 0;
  let unreadableCount = 0;
  let heicCount = 0;
  let next = 0;
  let done = 0;

  async function worker() {
    while (next < files.length) {
      const file = files[next];
      next += 1;
      try {
        const buffer = await file.arrayBuffer();
        const id = await fingerprint(buffer);
        if (seen.has(id)) {
          duplicateCount += 1;
        } else {
          seen.add(id);
          const taken = readTakenTime(buffer);
          const looked = await lookAt(file);
          photos.push({
            id,
            file,
            name: file.name,
            ...looked,
            takenAt: taken ?? file.lastModified,
            timeEstimated: taken === null,
          });
        }
      } catch {
        unreadableCount += 1;
        if (/\.(heic|heif)$/i.test(file.name)) heicCount += 1;
      }
      done += 1;
      onProgress(done, files.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(WORKERS, files.length) }, worker));
  return { photos, duplicateCount, unreadableCount, heicCount };
}
