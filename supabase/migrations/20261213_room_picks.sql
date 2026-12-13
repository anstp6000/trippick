-- 방에서 한 사람이 고른 사진 표시. 다른 사람들이 고른 사진만 받을 수 있다. (D30)
alter table public.room_photos add column picked boolean not null default false;
