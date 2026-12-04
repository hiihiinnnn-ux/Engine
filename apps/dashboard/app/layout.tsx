import type { Metadata } from "next";
import { Console } from "../src/console";
import "./globals.css";
import "./motion.css";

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
      <body>
        <Console>{children}</Console>
      </body>
    </html>
  );
}
