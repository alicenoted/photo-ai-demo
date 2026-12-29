import type { NextConfig } from "next";

const TOOLS = "https://my-tools-amber-pi.vercel.app";

const nextConfig: NextConfig = {
  // 舊網址。其他工具已搬到 my-tools
  async redirects() {
    return [
      { source: "/photo", destination: "/", permanent: false },
      { source: "/embed/photo", destination: "/", permanent: false },
      { source: "/todo", destination: `${TOOLS}/todo`, permanent: false },
      { source: "/todo-classic", destination: `${TOOLS}/todo-classic`, permanent: false },
      { source: "/apps/todo-classic/index.html", destination: `${TOOLS}/apps/todo-classic/index.html`, permanent: false },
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
