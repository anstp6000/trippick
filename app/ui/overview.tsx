import { dayKey, formatDay, formatTime } from "@/lib/format";
import type { Photo } from "@/lib/photos";

type DaySection = { key: string; label: string; photos: Photo[] };

function splitByDay(photos: Photo[]): DaySection[] {
  const sections: DaySection[] = [];
  for (const photo of photos) {
    const key = dayKey(photo.takenAt);
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.photos.push(photo);
    else sections.push({ key, label: formatDay(photo.takenAt), photos: [photo] });
  }
  return sections;
}

/** 찍은 시간 순으로 놓인 사진을 날짜별로 보여 준다. photos는 이미 시간 순이어야 한다. */
export default function Overview({ photos }: { photos: Photo[] }) {
  return (
    <div data-testid="photo-grid" className="animate-rise">
      {splitByDay(photos).map((section) => (
        <section key={section.key} className="mt-6 first:mt-4">
          <h2 className="text-[15px] font-semibold leading-[22px]">
            {section.label}
          </h2>
          <ul className="mt-2 grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4 md:grid-cols-6">
            {section.photos.map((photo) => (
              <li key={photo.id}>
                <div className="relative aspect-square overflow-hidden rounded-[10px] bg-raised">
                  {/* 브라우저 안에서 만든 작은 그림이라 next/image를 쓰지 않는다. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.thumbUrl}
                    alt={photo.name}
                    className="h-full w-full object-cover"
                  />
                  {photo.timeEstimated && (
                    <span className="absolute bottom-1 left-1 rounded bg-ink/60 px-1 text-[11px] leading-4 text-white">
                      시각 추정
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-4 tabular-nums text-muted">
                  {formatTime(photo.takenAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
