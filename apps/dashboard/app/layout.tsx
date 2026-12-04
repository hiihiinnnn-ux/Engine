import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alsaf AI Engine",
  description: "لوحة تحكم محرّك الذكاء الاصطناعي للصف",
  icons: "/brand/icon.png",
};
export const dynamic = "force-dynamic";

export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
