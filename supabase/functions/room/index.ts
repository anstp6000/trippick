// 같이 간 사람들이 사진을 모으는 "방"의 서버 쪽 일.
// 방 번호(무작위 값)를 아는 사람만 올리고 받을 수 있다. 저장 공간은 비공개라서
// 올리기와 받기는 이 함수가 내주는 잠깐 쓰는 주소로만 된다. 방은 7일 뒤 지운다. (D29)
// 한 사람이 고른 사진을 방에 알리면 다른 사람들이 그 사진만 받을 수 있다. (D30)

import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "rooms";
/** 방 하나에 담는 사진 수 (무료 저장 공간 1GB 안에서 시험하는 동안의 값) */
const ROOM_MAX_PHOTOS = 300;
/** 모든 방을 합친 크기가 이보다 커지면 더 받지 않는다 */
const TOTAL_MAX_BYTES = 900 * 1024 * 1024;
const FILE_MAX_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_SECONDS = 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function fail(reason: string, status = 400): Response {
  return reply({ ok: false, reason }, status);
}

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

type Body = Record<string, unknown>;

function uuid(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;
}

/** 방이 있고 아직 지워질 때가 안 됐으면 지워지는 시각을 돌려준다. */
async function findRoom(roomId: string): Promise<string | null> {
  const { data } = await admin
    .from("rooms")
    .select("expires_at")
    .eq("id", roomId)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data ? (data.expires_at as string) : null;
}

async function create(): Promise<Response> {
  const { data, error } = await admin.from("rooms").insert({}).select("id, expires_at").single();
  if (error || !data) return fail("not-created", 500);
  return reply({ ok: true, roomId: data.id, expiresAt: data.expires_at }, 201);
}

async function info(body: Body): Promise<Response> {
  const roomId = uuid(body.roomId);
  const visitorId = uuid(body.visitorId);
  if (!roomId || !visitorId) return fail("bad-request");
  const expiresAt = await findRoom(roomId);
  if (!expiresAt) return fail("no-room", 404);
  const { data, error } = await admin
    .from("room_photos")
    .select("sha256, name, size_bytes, taken_at, uploader_id, picked")
    .eq("room_id", roomId)
    .order("taken_at", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(ROOM_MAX_PHOTOS);
  if (error) return fail("not-read", 500);
  const people = new Set((data ?? []).map((row) => row.uploader_id));
  return reply({
    ok: true,
    expiresAt,
    maxPhotos: ROOM_MAX_PHOTOS,
    people: people.size,
    photos: (data ?? []).map((row) => ({
      sha: row.sha256,
      name: row.name,
      size: row.size_bytes,
      takenAt: row.taken_at,
      mine: row.uploader_id === visitorId,
      picked: row.picked === true,
    })),
  });
}

async function signUpload(body: Body): Promise<Response> {
  const roomId = uuid(body.roomId);
  const files = Array.isArray(body.files) ? body.files.slice(0, 100) : null;
  if (!roomId || !files) return fail("bad-request");
  if (!(await findRoom(roomId))) return fail("no-room", 404);

  const { data: rows, error } = await admin
    .from("room_photos")
    .select("sha256")
    .eq("room_id", roomId)
    .limit(ROOM_MAX_PHOTOS + 100);
  if (error) return fail("not-read", 500);
  const known = new Set((rows ?? []).map((row) => row.sha256 as string));
  const { data: totalBytes } = await admin.rpc("rooms_total_bytes");
  let total = Number(totalBytes ?? 0);
  let count = known.size;

  const uploads: { sha: string; path: string; token: string }[] = [];
  const already: string[] = [];
  const refused: { sha: string; reason: string }[] = [];
  for (const each of files as Body[]) {
    const sha = typeof each.sha === "string" && SHA.test(each.sha) ? each.sha : null;
    const size = typeof each.size === "number" && Number.isInteger(each.size) ? each.size : 0;
    const extension = typeof each.type === "string" ? EXTENSIONS[each.type] : undefined;
    if (!sha) continue;
    if (known.has(sha)) {
      already.push(sha);
      continue;
    }
    if (!extension || size <= 0 || size > FILE_MAX_BYTES) {
      refused.push({ sha, reason: "bad-file" });
      continue;
    }
    if (count >= ROOM_MAX_PHOTOS) {
      refused.push({ sha, reason: "room-full" });
      continue;
    }
    if (total + size > TOTAL_MAX_BYTES) {
      refused.push({ sha, reason: "storage-full" });
      continue;
    }
    const path = `${roomId}/${sha}.${extension}`;
    const { data, error: signError } = await admin.storage
      .from(BUCKET)
      .createSignedUploadUrl(path, { upsert: true });
    if (signError || !data) {
      refused.push({ sha, reason: "not-signed" });
      continue;
    }
    uploads.push({ sha, path, token: data.token });
    known.add(sha);
    count += 1;
    total += size;
  }
  return reply({ ok: true, uploads, already, refused });
}

async function confirm(body: Body): Promise<Response> {
  const roomId = uuid(body.roomId);
  const visitorId = uuid(body.visitorId);
  const files = Array.isArray(body.files) ? body.files.slice(0, 100) : null;
  if (!roomId || !visitorId || !files) return fail("bad-request");
  if (!(await findRoom(roomId))) return fail("no-room", 404);

  // 정말 올라온 파일만 목록에 넣는다. 크기는 저장 공간에 기록된 값을 쓴다.
  const stored = new Map<string, { path: string; size: number }>();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(BUCKET).list(roomId, { limit: 1000, offset });
    if (error) return fail("not-read", 500);
    for (const object of data ?? []) {
      const sha = object.name.split(".")[0];
      const size = Number(object.metadata?.size ?? 0);
      if (SHA.test(sha) && size > 0) stored.set(sha, { path: `${roomId}/${object.name}`, size });
    }
    if (!data || data.length < 1000) break;
  }

  const rows = [];
  for (const each of files as Body[]) {
    const sha = typeof each.sha === "string" ? each.sha : "";
    const object = stored.get(sha);
    if (!object) continue;
    const name = typeof each.name === "string" ? each.name.slice(0, 200).trim() : "";
    const takenAt =
      typeof each.takenAt === "number" && Number.isFinite(each.takenAt) && each.takenAt > 0
        ? new Date(each.takenAt).toISOString()
        : null;
    rows.push({
      room_id: roomId,
      uploader_id: visitorId,
      sha256: sha,
      name: name || `${sha.slice(0, 8)}.jpg`,
      size_bytes: object.size,
      taken_at: takenAt,
      path: object.path,
    });
  }
  if (rows.length > 0) {
    const { error } = await admin
      .from("room_photos")
      .upsert(rows, { onConflict: "room_id,sha256", ignoreDuplicates: true });
    if (error) return fail("not-saved", 500);
  }
  return reply({ ok: true, saved: rows.length });
}

async function signDownload(body: Body): Promise<Response> {
  const roomId = uuid(body.roomId);
  const shas = Array.isArray(body.shas)
    ? body.shas.filter((sha): sha is string => typeof sha === "string" && SHA.test(sha)).slice(0, 100)
    : null;
  if (!roomId || !shas || shas.length === 0) return fail("bad-request");
  if (!(await findRoom(roomId))) return fail("no-room", 404);
  const { data: rows, error } = await admin
    .from("room_photos")
    .select("sha256, path")
    .eq("room_id", roomId)
    .in("sha256", shas);
  if (error) return fail("not-read", 500);
  const paths = (rows ?? []).map((row) => row.path as string);
  if (paths.length === 0) return reply({ ok: true, urls: [] });
  const { data, error: signError } = await admin.storage
    .from(BUCKET)
    .createSignedUrls(paths, DOWNLOAD_SECONDS);
  if (signError || !data) return fail("not-signed", 500);
  const shaByPath = new Map((rows ?? []).map((row) => [row.path as string, row.sha256 as string]));
  return reply({
    ok: true,
    urls: data
      .filter((each) => each.signedUrl && each.path)
      .map((each) => ({ sha: shaByPath.get(each.path!)!, url: each.signedUrl })),
  });
}

/**
 * 방의 "고른 사진" 목록을 보낸 목록으로 바꾼다. 방에 있는 사진만 표시된다.
 * 마지막으로 보낸 목록만 남는다. 빈 목록을 보내면 표시가 모두 지워진다.
 */
async function setPicks(body: Body): Promise<Response> {
  const roomId = uuid(body.roomId);
  const shas = Array.isArray(body.shas)
    ? [
        ...new Set(
          body.shas.filter((sha): sha is string => typeof sha === "string" && SHA.test(sha)),
        ),
      ].slice(0, ROOM_MAX_PHOTOS)
    : null;
  if (!roomId || !shas) return fail("bad-request");
  if (!(await findRoom(roomId))) return fail("no-room", 404);

  const { error: clearError } = await admin
    .from("room_photos")
    .update({ picked: false })
    .eq("room_id", roomId)
    .eq("picked", true);
  if (clearError) return fail("not-saved", 500);

  let picked = 0;
  for (let start = 0; start < shas.length; start += 100) {
    const { data, error } = await admin
      .from("room_photos")
      .update({ picked: true })
      .eq("room_id", roomId)
      .in("sha256", shas.slice(start, start + 100))
      .select("sha256");
    if (error) return fail("not-saved", 500);
    picked += data?.length ?? 0;
  }
  return reply({ ok: true, picked });
}

/** 지울 때가 지난 방의 사진과 기록을 지운다. 한 시간마다 불린다. 누가 불러도 결과는 같다. */
async function cleanup(): Promise<Response> {
  const { data: rooms, error } = await admin
    .from("rooms")
    .select("id")
    .lt("expires_at", new Date().toISOString())
    .limit(20);
  if (error) return fail("not-read", 500);
  let removedRooms = 0;
  let removedFiles = 0;
  for (const room of rooms ?? []) {
    let clean = true;
    for (let round = 0; round < 20; round += 1) {
      const { data: objects, error: listError } = await admin.storage
        .from(BUCKET)
        .list(room.id, { limit: 1000 });
      if (listError) {
        clean = false;
        break;
      }
      if (!objects || objects.length === 0) break;
      const { error: removeError } = await admin.storage
        .from(BUCKET)
        .remove(objects.map((object) => `${room.id}/${object.name}`));
      if (removeError) {
        clean = false;
        break;
      }
      removedFiles += objects.length;
    }
    if (!clean) continue;
    const { error: deleteError } = await admin.from("rooms").delete().eq("id", room.id);
    if (!deleteError) removedRooms += 1;
  }
  return reply({ ok: true, removedRooms, removedFiles });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return fail("bad-request", 405);
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return fail("bad-request");
  }
  try {
    switch (body.action) {
      case "create":
        return await create();
      case "info":
        return await info(body);
      case "sign-upload":
        return await signUpload(body);
      case "confirm":
        return await confirm(body);
      case "sign-download":
        return await signDownload(body);
      case "set-picks":
        return await setPicks(body);
      case "cleanup":
        return await cleanup();
      default:
        return fail("bad-request");
    }
  } catch {
    return fail("server-error", 500);
  }
});
