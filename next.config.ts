import type { NextConfig } from "next";

const TOOLS = "https://my-tools-amber-pi.vercel.app";

const nextConfig: NextConfig = {
  // 舊網址。其他工具已搬到 my-tools；待辦的資料還在瀏覽器裡，所以先帶到搬資料頁面
  async redirects() {
    return [
      { source: "/photo", destination: "/", permanent: false },
      { source: "/embed/photo", destination: "/", permanent: false },
      { source: "/todo", destination: "/move.html", permanent: false },
      { source: "/todo-classic", destination: "/move.html", permanent: false },
      { source: "/priority", destination: `${TOOLS}/priority`, permanent: false },
      { source: "/exit-checklist", destination: `${TOOLS}/exit-checklist`, permanent: false },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
