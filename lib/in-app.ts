// 카톡 같은 앱 안에서 열린 브라우저인지 알아본다. 이런 곳에서는 파일 내려받기가 막혀 있는 일이 많다.

export type InApp = "" | "kakao" | "other";

export function subscribeNothing(): () => void {
  return () => {};
}

export function readInApp(): InApp {
  const agent = window.navigator.userAgent;
  if (/KAKAOTALK/i.test(agent)) return "kakao";
  if (/Instagram|FBAN|FBAV|NAVER\(inapp|Line\/|DaumApps|everytimeApp/i.test(agent)) return "other";
  return "";
}

export function readInAppOnServer(): InApp {
  return "";
}

/** 카카오톡 안에서 지금 주소를 폰의 기본 브라우저로 여는 주소 */
export function kakaoExternalUrl(): string {
  return `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
}
