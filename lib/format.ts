const dayFormat = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
});

const shortDayFormat = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
});

const timeFormat = new Intl.DateTimeFormat("ko-KR", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** 같은 날인지 가르는 값 (예: 2026-11-20) */
export function dayKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** 2026년 11월 20일 금요일 */
export function formatDay(time: number): string {
  return dayFormat.format(time);
}

/** 11월 20일 */
export function formatShortDay(time: number): string {
  return shortDayFormat.format(time);
}

/** 오전 10:02 */
export function formatTime(time: number): string {
  return timeFormat.format(time);
}
