import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Gọi "/api/..." từ trình duyệt -> Vite chuyển tiếp sang backend :4000 (không cần cấu hình CORS)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": process.env.API_PROXY_TARGET || "http://localhost:4000" },
  },
});
