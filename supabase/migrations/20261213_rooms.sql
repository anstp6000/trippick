-- 같이 간 사람들이 사진을 모으는 방. 방 번호(무작위)를 아는 사람만 쓸 수 있다. (D29)
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create table public.room_photos (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  uploader_id uuid not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  name text not null check (char_length(name) between 1 and 200),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  taken_at timestamptz,
  path text not null,
  created_at timestamptz not null default now(),
  unique (room_id, sha256)
);

create index room_photos_room_id_idx on public.room_photos (room_id);

-- 브라우저에서 직접 읽거나 쓸 수 없게 막는다. 규칙을 하나도 두지 않으면 서버 함수만 접근한다.
alter table public.rooms enable row level security;
alter table public.room_photos enable row level security;
revoke all on public.rooms from anon, authenticated;
revoke all on public.room_photos from anon, authenticated;

-- 사진 원본을 두는 비공개 저장 공간. 한 장 25MB까지, 사진 형식만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rooms', 'rooms', false, 26214400,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;

-- 모든 방에 올라온 사진 크기의 합. 무료 저장 공간을 넘지 않게 서버 함수가 확인한다.
create function public.rooms_total_bytes() returns bigint
language sql stable
set search_path = ''
as $$ select coalesce(sum(size_bytes), 0)::bigint from public.room_photos $$;

revoke execute on function public.rooms_total_bytes() from public, anon, authenticated;
grant execute on function public.rooms_total_bytes() to service_role;

-- 지울 때가 지난 방과 사진을 한 시간마다 지운다. 서버 함수(room)의 cleanup을 부른다.
-- 주소의 프로젝트 이름은 실제 프로젝트에 맞게 바꾼다.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'trippick-room-cleanup',
  '17 * * * *',
  $job$
  select net.http_post(
    url := 'https://jmthcznpotflcobbnyzy.supabase.co/functions/v1/room',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "cleanup"}'::jsonb
  );
  $job$
);
