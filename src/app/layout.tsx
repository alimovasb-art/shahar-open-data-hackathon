import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import "./globals.css";

const onest = Onest({ variable: "--font-onest", subsets: ["latin", "cyrillic"], display: "swap" });

export const metadata: Metadata = {
  title: "Shahar Pulse · Аналитика районов Узбекистана",
  description: "Карта Узбекистана: население регионов и районов, прогноз до 2030 года, школы, детские сады и больницы на карте.",
};

export const viewport: Viewport = { themeColor: "#1E3A6B", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={onest.variable}>
      <body>{children}</body>
    </html>
  );
}
