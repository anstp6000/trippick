// 크게 볼 때 쓰는 원본 사진 주소. 최근에 본 몇 장만 기억하고 나머지는 메모리를 돌려준다.

import { decodeHeicFull } from "@/lib/heic";
import type { Photo } from "@/lib/photos";

const KEEP = 16;
/** 따로 풀어서 보여 주는 사진(HEIC)의 긴 변 크기. 확대해서 얼굴을 볼 수 있을 만큼. (가정) */
const DECODED_SIZE = 2560;
const cache = new Map<string, string>();
const loading = new Map<string, Promise<string>>();

function remember(id: string, url: string): void {
  cache.set(id, url);
  if (cache.size > KEEP) {
    const [oldestId, oldestUrl] = cache.entries().next().value as [string, string];
    cache.delete(oldestId);
    URL.revokeObjectURL(oldestUrl);
  }
}

/**
 * 크게 볼 주소를 바로 돌려준다.
 * 따로 풀어야 하는 사진(HEIC)인데 아직 풀지 않았으면 null이다. 그때는 loadFullUrl을 부른다.
 */
export function getFullUrl(photo: Photo): string | null {
  const known = cache.get(photo.id);
  if (known) {
    cache.delete(photo.id);
    cache.set(photo.id, known);
    return known;
  }
  if (photo.decoded) return null;
  const url = URL.createObjectURL(photo.file);
  remember(photo.id, url);
  return url;
}

/** 크게 볼 주소를 준비한다. HEIC는 브라우저 안에서 풀어 JPG로 만든 뒤 그 주소를 돌려준다. */
export function loadFullUrl(photo: Photo): Promise<string> {
  const ready = getFullUrl(photo);
  if (ready) return Promise.resolve(ready);
  const running = loading.get(photo.id);
  if (running) return running;
  const started = decodeHeicFull(photo.file, DECODED_SIZE)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      remember(photo.id, url);
      return url;
    })
    .finally(() => loading.delete(photo.id));
  loading.set(photo.id, started);
  return started;
}
