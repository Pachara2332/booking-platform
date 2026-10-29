import type { Metadata } from "next";
import { IBM_Plex_Sans_Thai } from "next/font/google";
import { PLATFORM_LOGO, PLATFORM_TOUCH_ICON } from "@/lib/branding";
import "./globals.css";

const plexThai = IBM_Plex_Sans_Thai({
  variable: "--font-plex-thai",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Queue Desk",
  description: "ระบบจองคิวและสั่งล่วงหน้าสำหรับร้านค้า",
  icons: { icon: PLATFORM_LOGO, apple: PLATFORM_TOUCH_ICON },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th" className={`${plexThai.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
