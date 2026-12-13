// 내려받기 숫자를 서버에 알린다. 실패해도 조용히 넘어간다. 내려받기는 이미 끝난 뒤다. (D17)

const VISITOR_KEY = "trippick.visitor";

export type DownloadRecord = {
  addedCount: number;
  duplicateCount: number;
  groupCount: number;
  pickedCount: number;
  elapsedSeconds: number;
  method: "zip" | "share";
};

/** 브라우저마다 한 번 만드는 무작위 번호. 이름, 메일, IP가 아니다. (D15) */
export function getVisitorId(): string {
  try {
    const known = window.localStorage.getItem(VISITOR_KEY);
    if (known) return known;
    const fresh = crypto.randomUUID();
    window.localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    // 저장을 막아 둔 브라우저에서는 이번 한 번만 쓰는 번호를 만든다.
    return crypto.randomUUID();
  }
}

export function recordDownload(record: DownloadRecord): void {
  try {
    void fetch("/api/downloads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...record,
        elapsedSeconds: Math.min(record.elapsedSeconds, 86400),
        visitorId: getVisitorId(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // 기록 실패는 알리지 않는다.
  }
}
