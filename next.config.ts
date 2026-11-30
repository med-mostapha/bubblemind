import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // Pin the project root to this folder. Without it, Next.js picks a
    // parent folder if it finds another lockfile there, and resolves files
    // relative to the wrong directory.
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
