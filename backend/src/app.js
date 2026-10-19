import express from "express";
import cors from "cors";
import morgan from "morgan";
import { notFound, errorHandler } from "./middlewares/error-handler.js";
import healthRoutes from "./modules/health/health.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import categoryRoutes from "./modules/categories/categories.routes.js";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));
  app.use(morgan("dev"));

  // ---- Đăng ký route của từng module tại đây ----
  app.use("/api/health", healthRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/categories", categoryRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
