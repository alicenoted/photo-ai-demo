import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

/** 英數字；中文用系統字型 */
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "二手拍上架",
  description: "匯入照片分組成商品，AI 填上架資料、查行情、做商品圖；進度自動保存，可手機電腦同步",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant" className={inter.variable}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
