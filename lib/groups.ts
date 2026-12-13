// 비슷한 사진을 묶는다. 묶기만 하고 고르거나 지우지 않는다. (지킬 것 2)

import type { Photo } from "@/lib/photos";

export type Group = {
  id: string;
  /** 선명한 사진이 앞에 온다. (D11) */
  photos: Photo[];
  /** 묶음에서 가장 먼저 찍은 시각 */
  takenAt: number;
  /** 찍은 시각을 아는 사진이 하나도 없는 묶음 */
  timeUnknown: boolean;
};

/** 밝기 무늬 64칸 중 이 칸 수 이하로 다르면 비슷한 사진으로 본다. (D10) */
export const SIMILAR_BITS = 10;
/** 찍은 시각이 이만큼 벌어지면 닮았어도 다른 장면으로 본다. (가정: 30분) */
const MAX_GAP_MS = 30 * 60 * 1000;
/** 여러 폰의 사진이 시간 순으로 섞여도 묶이도록 바로 앞 몇 장까지 견주어 본다. */
const LOOK_BACK = 4;
/** 바로 앞 사진이 아닐 때는 이 시간 안에 찍은 사진만 같은 묶음으로 본다. (가정: 5분) */
const LOOK_BACK_GAP_MS = 5 * 60 * 1000;
/** 묶음에서 가장 또렷한 사진보다 이 비율 아래면 흔들린 사진으로 표시한다. (가정: 40%) */
const BLURRY_RATIO = 0.4;

function countBits(value: number): number {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return (((bits + (bits >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** 두 사진의 밝기 무늬가 몇 칸 다른지 센다. */
export function patternDistance(a: Photo, b: Photo): number {
  return (
    countBits((a.patternHigh ^ b.patternHigh) >>> 0) +
    countBits((a.patternLow ^ b.patternLow) >>> 0)
  );
}

function byName(a: Photo, b: Photo): number {
  return a.name.localeCompare(b.name);
}

function finish(photos: Photo[], timeUnknown: boolean): Group {
  const timed = photos.filter((photo) => !photo.timeEstimated);
  const first = (timed.length > 0 ? timed : photos).reduce((a, b) =>
    a.takenAt <= b.takenAt ? a : b,
  );
  const sorted = [...photos].sort(
    (a, b) => b.sharpness - a.sharpness || byName(a, b),
  );
  return { id: sorted[0].id, photos: sorted, takenAt: first.takenAt, timeUnknown };
}

/**
 * 사진을 묶음으로 나눈다.
 * 1) 찍은 시각을 아는 사진은 시간 순으로 놓고, 바로 앞 몇 장 중 가장 닮은 사진의 묶음에 넣는다.
 *    두 폰으로 같은 장면을 번갈아 찍어도 한 묶음이 된다.
 * 2) 찍은 시각을 모르는 사진(카톡으로 받은 사진 등)은 가장 닮은 사진의 묶음에 붙인다. (D8)
 * 3) 붙일 곳이 없으면 따로 모아 이름 순으로 놓고 같은 방법으로 묶는다.
 */
export function buildGroups(photos: Photo[]): Group[] {
  const timed = photos
    .filter((photo) => !photo.timeEstimated)
    .sort((a, b) => a.takenAt - b.takenAt || byName(a, b));
  const untimed = photos.filter((photo) => photo.timeEstimated).sort(byName);

  const timedGroups: Photo[][] = [];
  const home = new Map<string, Photo[]>();
  timed.forEach((photo, index) => {
    let nearest: Photo | null = null;
    let nearestDistance = SIMILAR_BITS + 1;
    for (let back = 1; back <= LOOK_BACK && index - back >= 0; back += 1) {
      const candidate = timed[index - back];
      const gap = photo.takenAt - candidate.takenAt;
      if (gap > (back === 1 ? MAX_GAP_MS : LOOK_BACK_GAP_MS)) break;
      const distance = patternDistance(candidate, photo);
      if (distance < nearestDistance) {
        nearest = candidate;
        nearestDistance = distance;
      }
    }
    const current = nearest ? home.get(nearest.id) : undefined;
    if (current) {
      current.push(photo);
      home.set(photo.id, current);
    } else {
      const fresh = [photo];
      timedGroups.push(fresh);
      home.set(photo.id, fresh);
    }
  });

  const leftover: Photo[] = [];
  for (const photo of untimed) {
    let best: Photo | null = null;
    let bestDistance = SIMILAR_BITS + 1;
    for (const candidate of timed) {
      const distance = patternDistance(candidate, photo);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
    const target = best ? home.get(best.id) : undefined;
    if (target) target.push(photo);
    else leftover.push(photo);
  }

  const unknownGroups: Photo[][] = [];
  leftover.forEach((photo, index) => {
    const previous = leftover[index - 1];
    const current = unknownGroups[unknownGroups.length - 1];
    if (previous && current && patternDistance(previous, photo) <= SIMILAR_BITS) {
      current.push(photo);
    } else {
      unknownGroups.push([photo]);
    }
  });

  return [
    ...timedGroups.map((group) => finish(group, false)),
    ...unknownGroups.map((group) => finish(group, true)),
  ];
}

/** 묶음 안에서 흔들린 사진인지 알려 준다. 혼자 있는 사진은 비교할 것이 없어 표시하지 않는다. */
export function isBlurry(group: Group, photo: Photo): boolean {
  if (group.photos.length < 2) return false;
  const best = group.photos[0].sharpness;
  return best > 0 && photo.sharpness < best * BLURRY_RATIO;
}
