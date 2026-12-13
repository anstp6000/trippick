import { CheckIcon, HeartIcon, LockIcon } from "@/app/ui/icons";
import RoomEntry from "@/app/ui/room-entry";
import type { InApp } from "@/lib/in-app";

/** 설문에서 나온 걱정(지워질까 봐, 못 믿겠다, 직접 고르고 싶다)에 대한 약속 */
const PROMISES = [
  "사진첩의 사진은 지우지 않아요",
  "방을 만들지 않으면 사진은 내 브라우저 밖으로 나가지 않아요",
  "고르는 건 직접 해요. 대신 골라 주지 않아요",
];

/** 첫 화면에 보여 주는 예시 그림. 실제 사진이 아니라 코드로 그린 그림이다. */
function SamplePhoto() {
  return (
    <svg
      viewBox="0 0 120 86"
      preserveAspectRatio="xMidYMid slice"
      className="block h-full w-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sample-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6ec1ee" />
          <stop offset="1" stopColor="#e3f5fb" />
        </linearGradient>
      </defs>
      <rect width="120" height="86" fill="url(#sample-sky)" />
      <circle cx="96" cy="16" r="8" fill="#fff6d6" />
      <ellipse cx="36" cy="22" rx="16" ry="4.5" fill="#ffffff" opacity="0.8" />
      <rect y="44" width="120" height="18" fill="#2f9cc4" />
      <rect y="44" width="120" height="5" fill="#57b9d8" />
      <path d="M0 62 Q30 57 60 62 T120 62 V86 H0Z" fill="#efdcb4" />
      <g fill="#e2574c">
        <circle cx="50" cy="52" r="5" />
        <rect x="45" y="57" width="10" height="17" rx="4" />
      </g>
      <g fill="#2d3a55">
        <circle cx="64" cy="54" r="4.5" />
        <rect x="59.5" y="58.5" width="9" height="15" rx="3.5" />
      </g>
      <g fill="#f2b33d">
        <circle cx="76" cy="58" r="3.5" />
        <rect x="72.5" y="61.5" width="7" height="11" rx="3" />
      </g>
    </svg>
  );
}

export default function Home({
  inputId,
  filesInputId,
  rememberedCount,
  onReset,
  inApp,
  externalUrl,
}: {
  inputId: string;
  /** 안드로이드에서 파일 창으로 고르는 입력 칸. 안드로이드가 아니면 빈 글자 (D28) */
  filesInputId: string;
  /** 지난번에 고른 장수. 0이면 처음 온 것이다. */
  rememberedCount: number;
  onReset: () => void;
  /** 카톡 같은 앱 안의 브라우저로 열렸는지 */
  inApp: InApp;
  /** 폰의 기본 브라우저로 여는 주소. 없으면 빈 글자 */
  externalUrl: string;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-6 pt-5">
      <p className="text-[17px] font-semibold">트립픽</p>

      <div className="animate-rise">
        <h1 className="mt-7 text-[30px] font-semibold leading-[38px] tracking-[-0.02em]">
          여행 사진 300장,
          <br />
          보낼 것만 빠르게
        </h1>
        <p className="mt-3 text-[15px] leading-[22px] text-sub">
          여러 폰의 사진을 한 번에 넣으면 비슷한 사진을 한 묶음씩 크게 보여
          드려요. 눈 감은 사진도 확대해서 바로 비교하고, 마음에 드는 사진에
          하트만 누르세요
        </p>

        <div className="relative mt-5 aspect-[3/2] overflow-hidden rounded-2xl bg-raised">
          <SamplePhoto />
          <span className="absolute left-3 top-3 rounded-md bg-ink/60 px-2 py-1 text-xs text-white">
            비슷한 사진 4장 중 2번째
          </span>
          <span className="absolute bottom-3 right-3 grid size-12 place-items-center rounded-full bg-accent text-white shadow-[0_8px_24px_rgb(0_0_0/0.12)]">
            <HeartIcon size={22} filled />
          </span>
        </div>
      </div>

      <ul className="mt-5 flex flex-col gap-2 text-sm leading-5">
        {PROMISES.map((promise) => (
          <li key={promise} className="flex items-center gap-2">
            <span className="grid size-5 flex-none place-items-center rounded-full bg-raised text-ink">
              <CheckIcon size={12} />
            </span>
            {promise}
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-6">
        {inApp !== "" && (
          <div
            data-testid="in-app"
            className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-3 text-[13px] leading-5"
          >
            <p>
              {inApp === "kakao"
                ? "카카오톡 안에서는 사진 받기가 안 될 수 있어요"
                : "이 앱 안에서는 사진 받기가 안 될 수 있어요. 메뉴에서 다른 브라우저로 열어 주세요"}
            </p>
            {externalUrl && (
              <a
                href={externalUrl}
                className="flex h-9 flex-none items-center rounded-[10px] bg-white px-3 font-medium transition-colors duration-150 ease-soft active:bg-pressed"
              >
                다른 브라우저로 열기
              </a>
            )}
          </div>
        )}
        {rememberedCount > 0 && (
          <div
            data-testid="remembered"
            className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-3 text-[13px] leading-5"
          >
            <p className="tabular-nums">
              지난번에 고른 {rememberedCount.toLocaleString()}장이 있어요. 같은 사진을
              다시 넣으면 하트가 돌아와요
            </p>
            <button
              type="button"
              onClick={onReset}
              className="h-9 flex-none rounded-[10px] bg-white px-3 font-medium transition-colors duration-150 ease-soft active:bg-pressed"
            >
              처음부터 다시
            </button>
          </div>
        )}
        <label
          htmlFor={inputId}
          className="flex h-[52px] cursor-pointer items-center justify-center rounded-xl bg-accent text-base font-semibold text-white transition-transform duration-150 ease-soft active:scale-[0.98]"
        >
          사진 고르기
        </label>
        {filesInputId && (
          <label
            htmlFor={filesInputId}
            data-testid="files-button"
            className="mt-2 flex h-11 cursor-pointer items-center justify-center rounded-xl text-[14px] font-medium text-sub transition-colors duration-150 ease-soft active:bg-pressed"
          >
            100장보다 많으면 파일에서 고르기
          </label>
        )}
        <p className="mt-2 hidden text-center text-xs leading-4 text-muted pointer-fine:block">
          사진 파일을 이 창에 끌어다 놓아도 돼요
        </p>
        <RoomEntry />
        <p className="mt-3 flex items-center justify-center gap-2 text-xs leading-4 text-muted">
          <LockIcon size={16} />
          설치, 가입 없이 바로 써요. 몇 장 골랐는지 숫자만 기록해요
        </p>
      </div>
    </main>
  );
}
