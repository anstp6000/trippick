-- 내려받기 기록. 사진, 파일 이름, 찍은 장소는 칸 자체가 없다. 숫자와 무작위 번호만 남긴다. (D14, D15)
create table public.download_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- 브라우저마다 만든 무작위 번호. 이름, 메일, IP가 아니다.
  visitor_id uuid not null,
  added_count integer not null check (added_count between 1 and 3000),
  duplicate_count integer not null check (duplicate_count between 0 and 3000),
  group_count integer not null check (group_count between 0 and 3000),
  picked_count integer not null check (picked_count between 1 and 3000),
  elapsed_seconds integer not null check (elapsed_seconds between 0 and 86400),
  method text not null check (method in ('zip', 'share'))
);

comment on table public.download_events is '내려받기 한 번에 한 줄. 사진은 저장하지 않는다.';

-- RLS를 켠다. 규칙이 없는 동작(읽기, 고치기, 지우기)은 모두 막힌다. (D16)
alter table public.download_events enable row level security;

-- 권한도 한 줄 추가만 남긴다.
revoke all on public.download_events from anon, authenticated;
grant insert on public.download_events to anon, authenticated;

-- 누구나 한 줄 추가만 할 수 있다. 고른 장수가 넣은 장수보다 많은 줄은 받지 않는다.
create policy "anyone can add one download row"
  on public.download_events
  for insert
  to anon, authenticated
  with check (picked_count <= added_count and duplicate_count <= added_count);
