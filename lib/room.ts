// 같이 간 사람들이 사진을 모으는 "방". 방에 올린 사진만 서버에 올라가고 7일 뒤 지워진다. (D29)
// 방을 만들지 않고 혼자 고를 때는 이 파일의 코드가 돌지 않는다.

import { readTakenTime } from "@/lib/exif";
import { looksLikeHeic } from "@/lib/heic";
import { isPhotoFile } from "@/lib/photos";
import { getVisitorId } from "@/lib/record";
import { makeZip } from "@/lib/zip";

const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 한 번에 서버에 묻는 장수 */
const BATCH = 20;
/** 동시에 올리거나 받는 장수. 폰에서도 버틸 만큼만. */
const WORKERS = 3;
/** zip 한 파일에 담는 크기. 이보다 크면 여러 파일로 나눈다. 폰 메모리를 생각한 값 (가정) */
const ZIP_PART_BYTES = 200 * 1024 * 1024;
const FILE_MAX_BYTES = 25 * 1024 * 1024;

export type RoomPhoto = {
  sha: string;
  name: string;
  size: number;
  takenAt: string | null;
  /** 이 브라우저에서 올린 사진인지 */
  mine: boolean;
  /** 같이 간 사람이 고른 사진인지 (D30) */
  picked: boolean;
};

export type RoomInfo = {
  expiresAt: string;
  maxPhotos: number;
  /** 사진을 올린 사람 수 */
  people: number;
  photos: RoomPhoto[];
};

export class RoomGoneError extends Error {}

type Answer = { ok: boolean; reason?: string } & Record<string, unknown>;

async function call(body: Record<string, unknown>): Promise<Answer> {
  if (!BASE || !KEY) throw new Error("서버 설정이 없어요");
  const response = await fetch(`${BASE}/functions/v1/room`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY },
    body: JSON.stringify(body),
  });
  const answer = (await response.json()) as Answer;
  if (answer.reason === "no-room") throw new RoomGoneError("방이 없어요");
  if (!answer.ok) throw new Error(answer.reason ?? "서버가 답하지 않았어요");
  return answer;
}

// 방 번호는 주소 뒤에 붙는다. 예: /?room=...
const listeners = new Set<() => void>();

export function subscribeRoom(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

export function readRoomId(): string {
  const value = new URLSearchParams(window.location.search).get("room") ?? "";
  return UUID.test(value) ? value.toLowerCase() : "";
}

export function readRoomIdOnServer(): string {
  return "";
}

function go(search: string): void {
  window.history.pushState(null, "", `${window.location.pathname}${search}`);
  listeners.forEach((listener) => listener());
  window.scrollTo({ top: 0 });
}

/** 방 화면을 열면서 한 번 보여 줄 안내 */
let entryNote: { roomId: string; text: string; at: number } | null = null;

export function openRoom(roomId: string, note?: string): void {
  entryNote = note ? { roomId, text: note, at: Date.now() } : null;
  go(`?room=${roomId}`);
}

/** 방금 방을 열면서 남긴 안내가 있으면 돌려준다. */
export function readRoomNote(roomId: string): string {
  if (!entryNote || entryNote.roomId !== roomId) return "";
  return Date.now() - entryNote.at < 5000 ? entryNote.text : "";
}

export function leaveRoom(): void {
  go("");
}

export function roomLink(roomId: string): string {
  return `${window.location.origin}${window.location.pathname}?room=${roomId}`;
}

export async function createRoom(): Promise<string> {
  const answer = await call({ action: "create" });
  return answer.roomId as string;
}

export async function loadRoom(roomId: string): Promise<RoomInfo> {
  const answer = await call({ action: "info", roomId, visitorId: getVisitorId() });
  return answer as unknown as RoomInfo;
}

/** 서버가 받는 사진 종류로 바꾼다. 받지 않는 종류면 빈 글자. */
function photoType(file: File, buffer: ArrayBuffer): string {
  if (/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file.type;
  if (looksLikeHeic(buffer)) return "image/heic";
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 12));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42) return "image/webp";
  return "";
}

async function fingerprint(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 여러 일을 정해진 수만큼만 동시에 돌린다. */
async function inParallel<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await work(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(WORKERS, items.length) }, worker));
}

export type UploadResult = {
  uploaded: number;
  /** 방에 이미 있어서 다시 올리지 않은 장수 (다른 사람이 올린 같은 사진 포함) */
  already: number;
  /** 방이 꽉 차서 못 올린 장수 */
  roomFull: number;
  /** 저장 공간이 꽉 차서 못 올린 장수 */
  storageFull: number;
  /** 사진이 아니거나 너무 커서 못 올린 개수 */
  badFile: number;
  /** 올리다가 실패한 장수. 다시 올리면 된다. */
  failed: number;
};

type Ready = { file: File; sha: string; type: string; takenAt: number | null };

/** 고른 사진을 방에 올린다. 원래 파일 그대로 올라간다. */
export async function uploadToRoom(
  roomId: string,
  files: File[],
  onProgress: (done: number, total: number) => void,
): Promise<UploadResult> {
  const result: UploadResult = {
    uploaded: 0,
    already: 0,
    roomFull: 0,
    storageFull: 0,
    badFile: 0,
    failed: 0,
  };
  const visitorId = getVisitorId();
  const seen = new Set<string>();
  let done = 0;
  onProgress(0, files.length);

  for (let start = 0; start < files.length; start += BATCH) {
    const ready: Ready[] = [];
    for (const file of files.slice(start, start + BATCH)) {
      if (!isPhotoFile(file) || file.size === 0 || file.size > FILE_MAX_BYTES) {
        result.badFile += 1;
        continue;
      }
      const buffer = await file.arrayBuffer();
      const type = photoType(file, buffer);
      if (!type) {
        result.badFile += 1;
        continue;
      }
      const sha = await fingerprint(buffer);
      if (seen.has(sha)) {
        result.already += 1;
        continue;
      }
      seen.add(sha);
      ready.push({ file, sha, type, takenAt: readTakenTime(buffer) });
    }
    done = Math.min(files.length, start + BATCH) - ready.length;
    onProgress(done, files.length);
    if (ready.length === 0) continue;

    const signed = await call({
      action: "sign-upload",
      roomId,
      files: ready.map(({ sha, type, file }) => ({ sha, type, size: file.size })),
    });
    const uploads = signed.uploads as { sha: string; path: string; token: string }[];
    const refused = signed.refused as { sha: string; reason: string }[];
    result.already += (signed.already as string[]).length;
    for (const each of refused) {
      if (each.reason === "room-full") result.roomFull += 1;
      else if (each.reason === "storage-full") result.storageFull += 1;
      else if (each.reason === "bad-file") result.badFile += 1;
      else result.failed += 1;
    }
    done += ready.length - uploads.length;
    onProgress(done, files.length);

    const sent: Ready[] = [];
    await inParallel(uploads, async (upload) => {
      const item = ready.find((each) => each.sha === upload.sha);
      if (!item) return;
      try {
        const form = new FormData();
        form.append("cacheControl", "3600");
        form.append("", item.file.slice(0, item.file.size, item.type));
        const response = await fetch(
          `${BASE}/storage/v1/object/upload/sign/rooms/${upload.path}?token=${encodeURIComponent(upload.token)}`,
          { method: "PUT", headers: { apikey: KEY, "x-upsert": "true" }, body: form },
        );
        if (!response.ok) throw new Error("올리지 못했어요");
        sent.push(item);
      } catch {
        result.failed += 1;
      }
      done += 1;
      onProgress(done, files.length);
    });

    if (sent.length > 0) {
      const confirmed = await call({
        action: "confirm",
        roomId,
        visitorId,
        files: sent.map(({ sha, file, takenAt }) => ({ sha, name: file.name, takenAt })),
      });
      const saved = Number(confirmed.saved ?? 0);
      result.uploaded += saved;
      result.failed += sent.length - saved;
    }
  }
  onProgress(files.length, files.length);
  return result;
}

/**
 * 고른 사진을 방에 알린다. 방에 없는 사진은 먼저 올린다. (D30)
 * 방에는 마지막으로 보낸 목록만 남는다. 방에 고른 사진으로 표시된 장수를 돌려준다.
 */
export async function sendPicksToRoom(
  roomId: string,
  photos: { sha: string; file: File }[],
  onProgress: (done: number, total: number) => void,
): Promise<number> {
  await uploadToRoom(
    roomId,
    photos.map((photo) => photo.file),
    onProgress,
  );
  const answer = await call({
    action: "set-picks",
    roomId,
    shas: photos.map((photo) => photo.sha),
  });
  return Number(answer.picked ?? 0);
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 크기를 보고 zip 여러 파일로 나눈다. */
export function splitForZip(photos: RoomPhoto[]): RoomPhoto[][] {
  const parts: RoomPhoto[][] = [];
  let current: RoomPhoto[] = [];
  let bytes = 0;
  for (const photo of photos) {
    if (current.length > 0 && bytes + photo.size > ZIP_PART_BYTES) {
      parts.push(current);
      current = [];
      bytes = 0;
    }
    current.push(photo);
    bytes += photo.size;
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

/**
 * 방의 사진을 원래 파일 그대로 가져온다. 가져오지 못한 자리는 null이다.
 * 한 장을 가져올 때마다 onOne을 부른다.
 */
async function fetchFiles(
  roomId: string,
  photos: RoomPhoto[],
  onOne: () => void,
): Promise<(File | null)[]> {
  const urls = new Map<string, string>();
  for (let start = 0; start < photos.length; start += 100) {
    const signed = await call({
      action: "sign-download",
      roomId,
      shas: photos.slice(start, start + 100).map((photo) => photo.sha),
    });
    for (const each of signed.urls as { sha: string; url: string }[]) urls.set(each.sha, each.url);
  }

  const files: (File | null)[] = photos.map(() => null);
  await inParallel(
    photos.map((photo, position) => ({ photo, position })),
    async ({ photo, position }) => {
      const url = urls.get(photo.sha);
      for (let attempt = 0; url && attempt < 2 && !files[position]; attempt += 1) {
        try {
          const response = await fetch(url);
          if (!response.ok) continue;
          const blob = await response.blob();
          if (blob.size !== photo.size) continue;
          files[position] = new File([blob], photo.name, {
            type: blob.type,
            lastModified: photo.takenAt ? Date.parse(photo.takenAt) : Date.now(),
          });
        } catch {
          // 한 번 더 해 본다.
        }
      }
      onOne();
    },
  );
  return files;
}

/**
 * 방의 사진을 원래 파일 그대로 zip으로 받는다. 크면 zip 여러 개로 나눠 차례로 받는다.
 * 받지 못한 장수를 돌려준다.
 */
export async function downloadFromRoom(
  roomId: string,
  photos: RoomPhoto[],
  onProgress: (done: number, total: number) => void,
  /** zip 이름에 들어가는 말 */
  label = "모은사진",
): Promise<number> {
  const parts = splitForZip(photos);
  let done = 0;
  let missed = 0;
  onProgress(0, photos.length);

  for (let index = 0; index < parts.length; index += 1) {
    const files = await fetchFiles(roomId, parts[index], () => {
      done += 1;
      onProgress(done, photos.length);
    });
    const got = files.filter((file): file is File => file !== null);
    missed += files.length - got.length;
    if (got.length === 0) continue;
    const zip = await makeZip(got);
    const order = parts.length > 1 ? `_${index + 1}` : "";
    save(zip, `트립픽_${label}_${photos.length}장${order}.zip`);
    // 다음 zip을 받기 전에 브라우저가 앞의 파일을 저장할 틈을 준다.
    if (index < parts.length - 1) await new Promise((resolve) => window.setTimeout(resolve, 1500));
  }
  return missed;
}

/**
 * 방의 사진을 저장하지 않고 이 브라우저로 가져온다. 가져온 사진은 바로 묶어서 고르는 화면에 넣는다.
 * 한 장이라도 못 가져오면 missed에 그 장수가 들어간다.
 */
export async function takeFromRoom(
  roomId: string,
  photos: RoomPhoto[],
  onProgress: (done: number, total: number) => void,
): Promise<{ files: File[]; missed: number }> {
  let done = 0;
  onProgress(0, photos.length);
  const files = await fetchFiles(roomId, photos, () => {
    done += 1;
    onProgress(done, photos.length);
  });
  const got = files.filter((file): file is File => file !== null);
  return { files: got, missed: files.length - got.length };
}
