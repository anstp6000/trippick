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
};

export type ReadResult = {
  photos: Photo[];
  /** 같은 사진이라서 뺀 장수 */
  duplicateCount: number;
  /** 브라우저가 열지 못해 건너뛴 장수 (D5) */
  unreadableCount: number;
};

/** 한 번에 넣을 수 있는 장수 (D6) */
export const MAX_PHOTOS = 1000;

const THUMB_SIZE = 320;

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

async function makeThumb(
  file: File,
): Promise<{ thumbUrl: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas를 쓸 수 없어요");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.8),
    );
    if (!blob) throw new Error("작은 그림을 만들지 못했어요");
    return { thumbUrl: URL.createObjectURL(blob), width, height };
  } finally {
    bitmap.close();
  }
}

/**
 * 고른 파일을 한 장씩 읽어 같은 사진을 빼고 작은 그림을 만든다.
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

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    try {
      const buffer = await file.arrayBuffer();
      const id = await fingerprint(buffer);
      if (seen.has(id)) {
        duplicateCount += 1;
      } else {
        const thumb = await makeThumb(file);
        const taken = readTakenTime(buffer);
        seen.add(id);
        photos.push({
          id,
          file,
          name: file.name,
          ...thumb,
          takenAt: taken ?? file.lastModified,
          timeEstimated: taken === null,
        });
      }
    } catch {
      unreadableCount += 1;
    }
    onProgress(index + 1, files.length);
  }

  return { photos, duplicateCount, unreadableCount };
}
