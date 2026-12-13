// 비슷한 사진을 묶는다. 묶기만 하고 고르거나 지우지 않는다. (지킬 것 2)

import { GRAY_GRID, type Photo } from "@/lib/photos";

export type Group = {
  id: string;
  /** 선명한 사진이 앞에 온다. (D11) */
  photos: Photo[];
  /** 묶음에서 가장 먼저 찍은 시각 */
  takenAt: number;
  /** 찍은 시각을 아는 사진이 하나도 없는 묶음 */
  timeUnknown: boolean;
};

/**
 * 찍은 시각이 가까울수록 덜 닮아도 같은 묶음으로 본다. (D10)
 * 간격이 gapMs 이하일 때 색 분포가 color 이상 겹치거나 겹쳐 본 모양이 shape 이상 맞으면 닮은 사진이다.
 * 숫자는 실제 여행 사진 627장(4명, 3박 4일)으로 맞춘 값이다. (가정: 다른 여행에서도 통한다)
 */
const STEPS = [
  { gapMs: 5_000, color: 0.55, shape: 0.45 },
  { gapMs: 30_000, color: 0.66, shape: 0.6 },
  { gapMs: 120_000, color: 0.75, shape: 0.78 },
];
/** 이보다 오래 떨어진 사진은 닮았어도 다른 장면으로 본다. (2분) */
const MAX_GAP_MS = STEPS[STEPS.length - 1].gapMs;
/** 여러 폰의 사진이 시간 순으로 섞여도 묶이도록 앞의 몇 장까지 견주어 본다. */
const LOOK_BACK = 12;
/** 한 장면에 사진이 이보다 많으면 구도가 같은 것끼리 다시 나눈다. */
const SPLIT_OVER = 6;
/** 다시 나눌 때 두 무리의 평균 닮음이 이 값 이상이어야 한 묶음으로 합친다. */
const SPLIT_SIMILARITY = 0.66;
/** 찍은 시각을 모르는 사진은 이만큼 닮아야 묶는다. 시각으로 걸러 낼 수 없어서 기준이 높다. (가정) */
const NO_TIME_SIMILARITY = 0.85;
/** 찍은 시각을 모르는 사진은 색이 이만큼은 겹쳐야 모양까지 겹쳐 본다. */
const NO_TIME_COLOR_FLOOR = 0.7;
/** 겹쳐 볼 때 위아래, 좌우로 몇 칸까지 밀어 보는지. 손이 조금 움직인 사진을 잡는다. */
const SHIFT = 3;
/** 묶음에서 가장 또렷한 사진보다 이 비율 아래면 흔들린 사진으로 표시한다. (가정: 40%) */
const BLURRY_RATIO = 0.4;

/** 두 사진의 색 분포가 겹치는 정도. 0이면 전혀 다르고 1이면 똑같다. */
export function colorOverlap(a: Photo, b: Photo): number {
  let sum = 0;
  for (let index = 0; index < a.colors.length; index += 1) {
    sum += Math.min(a.colors[index], b.colors[index]);
  }
  return sum;
}

type Totals = { sums: Float64Array; squares: Float64Array };
const totalsOf = new WeakMap<Photo, Totals>();
const EDGE = GRAY_GRID + 1;

/** 네모 칸 안의 밝기 합을 바로 꺼낼 수 있게 미리 더해 둔 표를 만든다. */
function totals(photo: Photo): Totals {
  const known = totalsOf.get(photo);
  if (known) return known;
  const sums = new Float64Array(EDGE * EDGE);
  const squares = new Float64Array(EDGE * EDGE);
  for (let y = 0; y < GRAY_GRID; y += 1) {
    let rowSum = 0;
    let rowSquare = 0;
    for (let x = 0; x < GRAY_GRID; x += 1) {
      const value = photo.gray[y * GRAY_GRID + x];
      rowSum += value;
      rowSquare += value * value;
      sums[(y + 1) * EDGE + x + 1] = sums[y * EDGE + x + 1] + rowSum;
      squares[(y + 1) * EDGE + x + 1] = squares[y * EDGE + x + 1] + rowSquare;
    }
  }
  const made = { sums, squares };
  totalsOf.set(photo, made);
  return made;
}

function boxTotal(table: Float64Array, top: number, left: number, rows: number, columns: number) {
  const bottom = top + rows;
  const right = left + columns;
  return (
    table[bottom * EDGE + right] -
    table[top * EDGE + right] -
    table[bottom * EDGE + left] +
    table[top * EDGE + left]
  );
}

/**
 * 두 사진의 밝기 그림을 겹쳐 보고 모양이 맞는 정도를 잰다. 1이면 똑같다.
 * 조금씩 밀어 가며 가장 잘 맞는 자리의 값을 쓴다. 가로 사진과 세로 사진은 견주지 않는다.
 */
export function shapeOverlap(a: Photo, b: Photo): number {
  if (a.width > a.height !== b.width > b.height) return -1;
  const tableA = totals(a);
  const tableB = totals(b);
  let best = -1;
  for (let down = -SHIFT; down <= SHIFT; down += 1) {
    const topA = Math.max(0, down);
    const topB = Math.max(0, -down);
    const rows = GRAY_GRID - Math.abs(down);
    for (let across = -SHIFT; across <= SHIFT; across += 1) {
      const leftA = Math.max(0, across);
      const leftB = Math.max(0, -across);
      const columns = GRAY_GRID - Math.abs(across);
      let product = 0;
      for (let row = 0; row < rows; row += 1) {
        const atA = (topA + row) * GRAY_GRID + leftA;
        const atB = (topB + row) * GRAY_GRID + leftB;
        for (let column = 0; column < columns; column += 1) {
          product += a.gray[atA + column] * b.gray[atB + column];
        }
      }
      const count = rows * columns;
      const sumA = boxTotal(tableA.sums, topA, leftA, rows, columns);
      const sumB = boxTotal(tableB.sums, topB, leftB, rows, columns);
      const spreadA = boxTotal(tableA.squares, topA, leftA, rows, columns) - (sumA * sumA) / count;
      const spreadB = boxTotal(tableB.squares, topB, leftB, rows, columns) - (sumB * sumB) / count;
      const match =
        (product - (sumA * sumB) / count) /
        (Math.sqrt(Math.max(0, spreadA) * Math.max(0, spreadB)) + 1e-6);
      if (match > best) best = match;
    }
  }
  return best;
}

type Likeness = { color: number; shape: number; best: number };
/** 한 번 잰 닮음은 적어 둔다. 사진을 더 넣어도 이미 잰 쌍은 다시 재지 않는다. */
const likenessOf = new WeakMap<Photo, WeakMap<Photo, Likeness>>();

function likeness(earlier: Photo, later: Photo): Likeness {
  let row = likenessOf.get(earlier);
  if (!row) {
    row = new WeakMap();
    likenessOf.set(earlier, row);
  }
  let found = row.get(later);
  if (!found) {
    const color = colorOverlap(earlier, later);
    const shape = shapeOverlap(earlier, later);
    found = { color, shape, best: Math.max(color, shape) };
    row.set(later, found);
  }
  return found;
}

/** 찍은 시각을 모를 때 쓰는 닮음. 색이 많이 다르면 모양은 겹쳐 보지 않는다. */
function likenessWithoutTime(a: Photo, b: Photo): number {
  const color = colorOverlap(a, b);
  if (color < NO_TIME_COLOR_FLOOR) return 0;
  return Math.max(color, shapeOverlap(a, b));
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
 * 한 장면에 사진이 많으면 구도가 같은 것끼리 다시 나눈다.
 * 한 장씩 따로 둔 데서 시작해, 평균 닮음이 가장 큰 두 무리를 합치기를 되풀이한다.
 * 합칠 만큼 닮은 무리가 더 없으면 멈춘다.
 */
function splitScene(scene: number[], timed: Photo[]): number[][] {
  if (scene.length <= SPLIT_OVER) return [scene];
  const clusters = scene.map((index) => [index]);
  // between[a][b]: 무리 a와 무리 b 사이 모든 쌍의 닮음을 더한 값
  const between = scene.map((first, a) =>
    scene.map((second, b) =>
      a < b ? likeness(timed[first], timed[second]).best : 0,
    ),
  );
  for (;;) {
    let bestA = -1;
    let bestB = -1;
    let bestValue = SPLIT_SIMILARITY;
    for (let a = 0; a < clusters.length; a += 1) {
      for (let b = a + 1; b < clusters.length; b += 1) {
        const value = between[a][b] / (clusters[a].length * clusters[b].length);
        if (value >= bestValue) {
          bestA = a;
          bestB = b;
          bestValue = value;
        }
      }
    }
    if (bestA < 0) break;
    clusters[bestA] = [...clusters[bestA], ...clusters[bestB]].sort((x, y) => x - y);
    for (let other = 0; other < clusters.length; other += 1) {
      if (other === bestA || other === bestB) continue;
      const low = Math.min(other, bestA);
      const high = Math.max(other, bestA);
      between[low][high] += between[Math.min(other, bestB)][Math.max(other, bestB)];
    }
    clusters.splice(bestB, 1);
    between.splice(bestB, 1);
    for (const row of between) row.splice(bestB, 1);
  }
  return clusters;
}

/**
 * 사진을 묶음으로 나눈다.
 * 1) 찍은 시각을 아는 사진은 시간 순으로 놓고, 2분 안에 찍은 앞의 사진 중 가장 닮은 사진과 잇는다.
 *    찍은 시각이 가까울수록 덜 닮아도 잇는다. 두 폰으로 같은 장면을 번갈아 찍어도 이어진다.
 * 2) 이어진 사진이 많으면 구도가 같은 것끼리 다시 나눈다.
 * 3) 찍은 시각을 모르는 사진(카톡으로 받은 사진 등)은 아주 닮은 사진의 묶음에 붙인다. (D8)
 * 4) 붙일 곳이 없으면 따로 모아 이름 순으로 놓고 이웃끼리 견주어 묶는다.
 */
export function buildGroups(photos: Photo[]): Group[] {
  const timed = photos
    .filter((photo) => !photo.timeEstimated)
    .sort((a, b) => a.takenAt - b.takenAt || byName(a, b));
  const untimed = photos.filter((photo) => photo.timeEstimated).sort(byName);

  const parent = timed.map((_, index) => index);
  const rootOf = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };

  timed.forEach((photo, index) => {
    let nearest = -1;
    let nearestScore = -1;
    for (let back = 1; back <= LOOK_BACK && index - back >= 0; back += 1) {
      const candidate = timed[index - back];
      const gap = photo.takenAt - candidate.takenAt;
      if (gap > MAX_GAP_MS) break;
      const step = STEPS.find((each) => gap <= each.gapMs);
      if (!step) break;
      const like = likeness(candidate, photo);
      if (like.color >= step.color || like.shape >= step.shape) {
        // 닮음이 같으면 더 가까운 시각에 찍은 사진을 고른다.
        const score = like.best - gap / 1_000_000;
        if (score > nearestScore) {
          nearest = index - back;
          nearestScore = score;
        }
      }
    }
    if (nearest >= 0) parent[rootOf(index)] = rootOf(nearest);
  });

  const scenes = new Map<number, number[]>();
  timed.forEach((_, index) => {
    const root = rootOf(index);
    const scene = scenes.get(root);
    if (scene) scene.push(index);
    else scenes.set(root, [index]);
  });

  const timedGroups: Photo[][] = [];
  const home = new Map<string, Photo[]>();
  const parts = [...scenes.values()]
    .flatMap((scene) => splitScene(scene, timed))
    .sort((a, b) => a[0] - b[0]);
  for (const part of parts) {
    const group = part.map((index) => timed[index]);
    timedGroups.push(group);
    for (const photo of group) home.set(photo.id, group);
  }

  const leftover: Photo[] = [];
  for (const photo of untimed) {
    let best: Photo | null = null;
    let bestValue = NO_TIME_SIMILARITY;
    for (const candidate of timed) {
      const value = likenessWithoutTime(candidate, photo);
      if (value >= bestValue) {
        best = candidate;
        bestValue = value;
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
    if (previous && current && likenessWithoutTime(previous, photo) >= NO_TIME_SIMILARITY) {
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
