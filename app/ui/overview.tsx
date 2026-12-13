import { HeartIcon } from "@/app/ui/icons";
import { dayKey, formatDay, formatTime } from "@/lib/format";
import type { Group } from "@/lib/groups";

type Section = { key: string; label: string; items: { group: Group; index: number }[] };

function splitByDay(groups: Group[]): Section[] {
  const sections: Section[] = [];
  groups.forEach((group, index) => {
    const key = group.timeUnknown ? "unknown" : dayKey(group.takenAt);
    const label = group.timeUnknown
      ? "찍은 시각을 모르는 사진"
      : formatDay(group.takenAt);
    const last = sections[sections.length - 1];
    if (last && last.key === key) last.items.push({ group, index });
    else sections.push({ key, label, items: [{ group, index }] });
  });
  return sections;
}

/** 묶음을 날짜별, 시간 순으로 한눈에 보여 준다. 묶음을 누르면 크게 보기로 들어간다. */
export default function Overview({
  groups,
  picked,
  onToggle,
  onOpen,
}: {
  groups: Group[];
  picked: ReadonlySet<string>;
  onToggle: (photoId: string) => void;
  onOpen: (groupIndex: number) => void;
}) {
  return (
    <div data-testid="photo-grid" className="animate-rise">
      {splitByDay(groups).map((section) => (
        <section key={section.key} className="mt-6 first:mt-4">
          <h2 className="text-[15px] font-semibold leading-[22px]">
            {section.label}
          </h2>
          <ul className="mt-2 grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-6">
            {section.items.map(({ group, index }) => {
              const lead = group.photos[0];
              const count = group.photos.length;
              const pickedHere = group.photos.filter((photo) => picked.has(photo.id)).length;
              return (
                <li
                  key={group.id}
                  data-testid="group-tile"
                  data-group-id={group.id}
                  data-count={count}
                  data-picked={pickedHere}
                  className="relative"
                >
                  <button
                    type="button"
                    onClick={() => onOpen(index)}
                    aria-label={
                      count > 1 ? `비슷한 사진 ${count}장 크게 보기` : "사진 크게 보기"
                    }
                    className={`relative block aspect-square w-full overflow-hidden rounded-[10px] bg-raised outline-2 outline-offset-2 transition-[transform,outline-color] duration-150 ease-soft active:scale-[0.97] ${
                      pickedHere > 0 ? "outline outline-accent" : "outline outline-transparent"
                    } ${
                      count > 1
                        ? "shadow-[3px_3px_0_0_var(--color-pressed),6px_6px_0_0_var(--color-raised)]"
                        : ""
                    }`}
                  >
                    {/* 브라우저 안에서 만든 작은 그림이라 next/image를 쓰지 않는다. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={lead.thumbUrl}
                      alt={lead.name}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                    {count > 1 && (
                      <span className="absolute bottom-1 right-1 rounded bg-ink/60 px-1 text-[11px] leading-4 tabular-nums text-white">
                        {count}장
                      </span>
                    )}
                    {!group.timeUnknown && lead.timeEstimated && count === 1 && (
                      <span className="absolute bottom-1 left-1 rounded bg-ink/60 px-1 text-[11px] leading-4 text-white">
                        시각 추정
                      </span>
                    )}
                  </button>
                  {count === 1 ? (
                    <button
                      type="button"
                      onClick={() => onToggle(lead.id)}
                      aria-pressed={pickedHere > 0}
                      aria-label={pickedHere > 0 ? "고른 사진에서 빼기" : "이 사진 고르기"}
                      className={`absolute right-1 top-1 grid size-8 place-items-center rounded-full transition-[transform,background-color,color] duration-150 ease-soft active:scale-90 ${
                        pickedHere > 0 ? "bg-accent text-white" : "bg-white/90 text-ink"
                      }`}
                    >
                      <HeartIcon size={16} filled={pickedHere > 0} />
                    </button>
                  ) : (
                    pickedHere > 0 && (
                      <span className="pointer-events-none absolute right-1 top-1 flex h-6 items-center gap-1 rounded-full bg-accent px-2 text-xs tabular-nums text-white">
                        <HeartIcon size={12} filled />
                        {pickedHere}
                      </span>
                    )
                  )}
                  <p className="mt-2 h-4 text-xs leading-4 tabular-nums text-muted">
                    {group.timeUnknown ? "" : formatTime(group.takenAt)}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
