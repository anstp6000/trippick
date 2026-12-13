// 내려받기 숫자 한 줄을 Supabase에 남긴다. 사진, 파일 이름, 장소는 받지도 저장하지도 않는다. (D14)

import { createClient } from "@supabase/supabase-js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METHODS = ["zip", "share"];

/** 범위 안의 정수만 통과시킨다. */
function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return Response.json({ ok: false, reason: "not-configured" }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, reason: "bad-request" }, { status: 400 });
  }

  const visitorId = typeof body.visitorId === "string" && UUID.test(body.visitorId) ? body.visitorId : null;
  const addedCount = whole(body.addedCount, 1, 3000);
  const duplicateCount = whole(body.duplicateCount, 0, 3000);
  const groupCount = whole(body.groupCount, 0, 3000);
  const pickedCount = whole(body.pickedCount, 1, 3000);
  const elapsedSeconds = whole(body.elapsedSeconds, 0, 86400);
  const method = typeof body.method === "string" && METHODS.includes(body.method) ? body.method : null;

  if (
    visitorId === null ||
    addedCount === null ||
    duplicateCount === null ||
    groupCount === null ||
    pickedCount === null ||
    elapsedSeconds === null ||
    method === null ||
    pickedCount > addedCount ||
    duplicateCount > addedCount
  ) {
    return Response.json({ ok: false, reason: "out-of-range" }, { status: 400 });
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.from("download_events").insert({
    visitor_id: visitorId,
    added_count: addedCount,
    duplicate_count: duplicateCount,
    group_count: groupCount,
    picked_count: pickedCount,
    elapsed_seconds: elapsedSeconds,
    method,
  });
  if (error) {
    return Response.json({ ok: false, reason: "not-saved" }, { status: 502 });
  }
  return Response.json({ ok: true }, { status: 201 });
}
