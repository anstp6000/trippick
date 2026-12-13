"use client";

import { useState } from "react";
import { createRoom, openRoom } from "@/lib/room";

/** 첫 화면에서 같이 모으는 방을 만드는 버튼 (D29) */
export default function RoomEntry() {
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function make() {
    if (making) return;
    setMaking(true);
    setFailed(false);
    try {
      openRoom(await createRoom());
    } catch {
      setFailed(true);
      setMaking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid="room-entry"
        onClick={make}
        disabled={making}
        className="mt-2 h-12 w-full rounded-xl bg-raised text-[15px] font-medium transition-colors duration-150 ease-soft active:bg-pressed disabled:opacity-60"
      >
        {making ? "방을 만드는 중이에요" : "같이 간 사람들과 사진 모으기"}
      </button>
      {failed && (
        <p className="mt-2 text-center text-xs leading-4 text-danger">
          방을 만들지 못했어요. 다시 눌러 주세요
        </p>
      )}
    </>
  );
}
