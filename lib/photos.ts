// 사진을 브라우저 안에서만 읽는다. 서버로 보내는 코드는 이 파일에 없다. (지킬 것 1, D2)

import { readTakenTime } from "@/lib/exif";
import { decodeHeicSmall, looksLikeHeic } from "@/lib/heic";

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
  /** 가로세로 32칸으로 줄인 밝기 그림. 두 사진을 겹쳐 볼 때 쓴다. (D10) */
  gray: Float32Array;
  /** 색 분포. 그림을 네 칸으로 나누고 칸마다 64가지 색이 차지하는 비율을 적는다. (D10) */
  colors: Float32Array;
  /** 선명한 정도. 클수록 또렷하다. (D11) */
  sharpness: number;
  /** 브라우저가 바로 열지 못해 따로 풀어서 읽은 사진(HEIC). 크게 볼 때도 풀어서 보여 준다. (D26) */
  decoded: boolean;
};

export type ReadResult = {
  photos: Photo[];
  /** 같은 사진이라서 한 장으로 모은 장수 */
  duplicateCount: number;
  /** 브라우저가 열지 못해 건너뛴 장수 (D5) */
  unreadableCount: number;
  /** 그중 HEIC 사진 장수. 브라우저가 바로 열지 못하면 따로 풀어 읽는데, 그것도 안 된 경우다. */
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

/** 겹쳐 보기에 쓰는 밝기 그림의 한 변 칸 수 */
export const GRAY_GRID = 32;
/** 색을 빨강, 초록, 파랑 4단계씩 64가지로 나눈다 */
const COLOR_KINDS = 64;

/** 밝기 그림을 가로세로 32칸으로 줄인다. 칸마다 그 안에 든 점들의 평균 밝기를 적는다. */
function makeGrayGrid(gray: Float32Array, width: number, height: number): Float32Array {
  const cells = GRAY_GRID * GRAY_GRID;
  const sums = new Float64Array(cells);
  const counts = new Uint32Array(cells);
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(GRAY_GRID - 1, Math.floor((y * GRAY_GRID) / height));
    for (let x = 0; x < width; x += 1) {
      const column = Math.min(GRAY_GRID - 1, Math.floor((x * GRAY_GRID) / width));
      sums[row * GRAY_GRID + column] += gray[y * width + x];
      counts[row * GRAY_GRID + column] += 1;
    }
  }
  const grid = new Float32Array(cells);
  for (let cell = 0; cell < cells; cell += 1) {
    grid[cell] = sums[cell] / Math.max(1, counts[cell]);
  }
  return grid;
}

/**
 * 색 분포를 만든다. 그림을 위아래, 좌우 네 칸으로 나누고
 * 칸마다 64가지 색이 각각 얼마나 차지하는지 적는다. 네 칸을 더하면 1이 된다.
 */
function makeColors(image: ImageData): Float32Array {
  const { data, width, height } = image;
  const counts = new Float64Array(4 * COLOR_KINDS);
  const totals = new Float64Array(4);
  for (let y = 0; y < height; y += 1) {
    const half = Math.min(1, Math.floor((y * 2) / height)) * 2;
    for (let x = 0; x < width; x += 1) {
      const quarter = half + Math.min(1, Math.floor((x * 2) / width));
      const at = (y * width + x) * 4;
      const kind = (data[at] >> 6) * 16 + (data[at + 1] >> 6) * 4 + (data[at + 2] >> 6);
      counts[quarter * COLOR_KINDS + kind] += 1;
      totals[quarter] += 1;
    }
  }
  const colors = new Float32Array(4 * COLOR_KINDS);
  for (let index = 0; index < colors.length; index += 1) {
    const total = Math.max(1, totals[Math.floor(index / COLOR_KINDS)]);
    colors[index] = counts[index] / total / 4;
  }
  return colors;
}

/**
 * 선명한 정도를 잰다. 이웃한 점과 밝기 차이가 클수록 또렷한 사진이다.
 * 가로세로를 절반으로 줄인 뒤에 잰다. 그래야 사진을 줄이는 방법이 달라도 값이 비슷하게 나온다.
 * (HEIC는 파일 안에 든 작은 그림으로 재는데, 줄이지 않고 재면 다른 사진보다 훨씬 흐리게 나온다)
 */
function measureSharpness(fullGray: Float32Array, fullWidth: number, fullHeight: number): number {
  const width = fullWidth >> 1;
  const height = fullHeight >> 1;
  if (width < 3 || height < 3) return 0;
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * 2 * fullWidth + x * 2;
      gray[y * width + x] =
        (fullGray[at] + fullGray[at + 1] + fullGray[at + fullWidth] + fullGray[at + fullWidth + 1]) / 4;
    }
  }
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
  "thumbUrl" | "width" | "height" | "gray" | "colors" | "sharpness" | "decoded"
>;

type Opened = { bitmap: ImageBitmap; width: number; height: number; decoded: boolean };

/**
 * 사진을 연다. 브라우저가 바로 열지 못하는 HEIC는 따로 풀어서 작은 그림으로 받는다.
 * width, height는 사진의 원래 크기다.
 */
async function open(file: File, buffer: ArrayBuffer): Promise<Opened> {
  try {
    const bitmap = await createImageBitmap(file);
    return { bitmap, width: bitmap.width, height: bitmap.height, decoded: false };
  } catch (error) {
    if (!looksLikeHeic(buffer)) throw error;
    const small = await decodeHeicSmall(buffer, THUMB_SIZE);
    const bitmap = await createImageBitmap(small.image);
    return { bitmap, width: small.width, height: small.height, decoded: true };
  }
}

/** 사진을 한 번 열어 작은 그림, 닮음을 잴 재료, 선명한 정도를 함께 만든다. */
async function lookAt(file: File, buffer: ArrayBuffer): Promise<Looked> {
  const { bitmap, width, height, decoded } = await open(file, buffer);
  try {
    const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("canvas를 쓸 수 없어요");
    // 큰 사진을 줄일 때 점을 건너뛰지 않고 고르게 섞는다. 건너뛰면 실제보다 또렷하게 재진다.
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const fullGray = toGray(image);
    const gray = makeGrayGrid(fullGray, canvas.width, canvas.height);
    const colors = makeColors(image);
    const sharpness = measureSharpness(fullGray, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.8),
    );
    if (!blob) throw new Error("작은 그림을 만들지 못했어요");
    return {
      thumbUrl: URL.createObjectURL(blob),
      width,
      height,
      gray,
      colors,
      sharpness,
      decoded,
    };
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
          // HEIC를 풀 때 buffer를 넘겨주므로 buffer를 쓰는 일은 이 줄보다 앞에 둔다.
          const looked = await lookAt(file, buffer);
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
