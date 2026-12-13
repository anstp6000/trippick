// 크롬처럼 HEIC를 바로 열지 못하는 브라우저에서 HEIC 사진을 풀어 읽는다.
// 푸는 일은 lib/heic-worker.ts가 이 브라우저 안에서 한다. HEIC 사진을 만났을 때만 불러온다.

import type { HeicReply, HeicRequest } from "@/lib/heic-worker";

/** 파일 앞부분을 보고 HEIC 계열 사진인지 알아본다. 파일 이름은 믿지 않는다. */
export function looksLikeHeic(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 16) return false;
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64));
  const text = String.fromCharCode(...bytes);
  if (text.slice(4, 8) !== "ftyp") return false;
  return /heic|heix|hevc|hevx|heim|heis|mif1|msf1/.test(text.slice(8));
}

type Waiting = { resolve: (reply: HeicReply) => void; reject: (error: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, Waiting>();

function failAll(): void {
  for (const each of waiting.values()) each.reject(new Error("HEIC를 풀지 못했어요"));
  waiting.clear();
  worker?.terminate();
  worker = null;
}

function getWorker(): Worker {
  if (worker) return worker;
  const made = new Worker(new URL("./heic-worker.ts", import.meta.url), { type: "module" });
  made.onmessage = (event: MessageEvent<HeicReply>) => {
    const each = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    each?.resolve(event.data);
  };
  made.onerror = failAll;
  worker = made;
  return made;
}

function ask(kind: HeicRequest["kind"], buffer: ArrayBuffer, maxSize: number): Promise<HeicReply> {
  return new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    waiting.set(id, { resolve, reject });
    const request: HeicRequest = { id, kind, buffer, maxSize };
    getWorker().postMessage(request, [buffer]);
  });
}

/**
 * 목록에 쓸 작은 그림을 만든다. width, height는 사진의 원래 크기다.
 * buffer는 일꾼에게 넘겨주므로 부른 뒤에는 쓸 수 없다.
 */
export async function decodeHeicSmall(
  buffer: ArrayBuffer,
  maxSize: number,
): Promise<{ image: ImageData; width: number; height: number }> {
  const reply = await ask("small", buffer, maxSize);
  if (!reply.ok || reply.kind !== "small") throw new Error("HEIC를 풀지 못했어요");
  return {
    image: new ImageData(new Uint8ClampedArray(reply.pixels), reply.pixelWidth, reply.pixelHeight),
    width: reply.width,
    height: reply.height,
  };
}

/** 크게 볼 그림을 JPG로 만든다. 내려받는 파일은 이것이 아니라 원래 HEIC 파일이다. */
export async function decodeHeicFull(file: File, maxSize: number): Promise<Blob> {
  const reply = await ask("full", await file.arrayBuffer(), maxSize);
  if (!reply.ok || reply.kind !== "full") throw new Error("HEIC를 풀지 못했어요");
  return reply.blob;
}
