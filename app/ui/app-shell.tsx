"use client";

import { useSyncExternalStore } from "react";
import PhotoBoard from "@/app/ui/photo-board";
import Room from "@/app/ui/room";
import { readRoomId, readRoomIdOnServer, subscribeRoom } from "@/lib/room";

/** 주소에 방 번호가 있으면 같이 모으는 방을, 없으면 혼자 고르는 화면을 보여 준다. (D29) */
export default function AppShell() {
  const roomId = useSyncExternalStore(subscribeRoom, readRoomId, readRoomIdOnServer);
  return roomId ? <Room key={roomId} roomId={roomId} /> : <PhotoBoard />;
}
