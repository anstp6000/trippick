# supabase

같이 모으는 방(D29, S9)의 서버 쪽 코드.

- `functions/room/index.ts`: 서버 함수. Supabase 프로젝트에 `room`이라는 이름으로 올라가 있다 (JWT 검사 끔. 방 번호가 열쇠다)
- `migrations/`: 방 표, 저장 공간, 한 시간마다 지우는 예약 작업, 고른 사진 표시 칸을 만든 SQL
