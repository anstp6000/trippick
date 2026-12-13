import type { Metadata, Viewport } from "next";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

const TITLE = "트립픽, 여행 사진 골라 보내기";
const DESCRIPTION =
  "여러 폰의 여행 사진을 한 번에 넣으면 비슷한 사진끼리 묶어 드려요. 크게 비교하고 하트만 누르면 고른 사진을 원본 그대로 받아요. 설치, 가입 없이 바로 써요";

export const metadata: Metadata = {
  metadataBase: new URL("https://trippick-gold.vercel.app"),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "트립픽",
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: "트립픽",
    locale: "ko_KR",
    type: "website",
    url: "/",
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
