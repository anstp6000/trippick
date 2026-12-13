// 크게 볼 때 쓰는 원본 사진 주소. 최근에 본 몇 장만 기억하고 나머지는 메모리를 돌려준다.

import type { Photo } from "@/lib/photos";

const KEEP = 16;
const cache = new Map<string, string>();

export function getFullUrl(photo: Photo): string {
  const known = cache.get(photo.id);
  if (known) {
    cache.delete(photo.id);
    cache.set(photo.id, known);
    return known;
  }
  const url = URL.createObjectURL(photo.file);
  cache.set(photo.id, url);
  if (cache.size > KEEP) {
    const [oldestId, oldestUrl] = cache.entries().next().value as [string, string];
    cache.delete(oldestId);
    URL.revokeObjectURL(oldestUrl);
  }
  return url;
}
