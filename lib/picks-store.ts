// 고른 사진의 지문 목록을 브라우저에 저장한다. 사진은 저장하지 않는다. (D3)
// 창을 닫았다가 같은 사진을 다시 넣으면 하트가 돌아온다.

const KEY = "trippick.picks";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const listeners = new Set<() => void>();
/** 저장을 막아 둔 브라우저에서 쓰는 임시 기억 */
let memory = "";

export function subscribePicks(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function readPicksRaw(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return memory;
  }
}

export function readPicksOnServer(): string {
  return "";
}

/** 저장된 글을 지문 목록으로 바꾼다. 30일이 지났거나 모양이 다르면 빈 목록. */
export function parsePicks(raw: string): string[] {
  if (!raw) return [];
  try {
    const saved = JSON.parse(raw) as { ids?: unknown; savedAt?: unknown };
    if (!Array.isArray(saved.ids) || typeof saved.savedAt !== "number") return [];
    if (Date.now() - saved.savedAt > KEEP_MS) return [];
    return saved.ids.filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

export function writePicks(ids: string[]): void {
  memory = ids.length > 0 ? JSON.stringify({ ids, savedAt: Date.now() }) : "";
  try {
    if (memory) window.localStorage.setItem(KEY, memory);
    else window.localStorage.removeItem(KEY);
  } catch {
    // 저장을 못 해도 이번 창에서는 그대로 쓸 수 있다.
  }
  listeners.forEach((listener) => listener());
}
