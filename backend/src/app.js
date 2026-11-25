import express from "express";
import cors from "cors";
import morgan from "morgan";
import { notFound, errorHandler } from "./middlewares/error-handler.js";
import healthRoutes from "./modules/health/health.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import categoryRoutes from "./modules/categories/categories.routes.js";
import { shopRoutes, adminShopRoutes } from "./modules/shops/shops.routes.js";
import sellerProductRoutes from "./modules/seller-products/seller-products.routes.js";
import adminStorageRoutes from "./modules/admin-storage/admin-storage.routes.js";
import cartRoutes from "./modules/cart/cart.routes.js";
import productRoutes from "./modules/products/products.routes.js";
import { flashSaleRoutes, adminFlashSaleRoutes } from "./modules/flash-sales/flash-sales.routes.js";
import statsRoutes from "./modules/stats/stats.routes.js";
import { orderRoutes, sellerOrderRoutes, voucherRoutes } from "./modules/orders/orders.routes.js";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));
  app.use(morgan("dev"));

  // ---- Đăng ký route của từng module tại đây ----
  app.use("/api/health", healthRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/categories", categoryRoutes);           // + F2 quản trị danh mục (TV1)
  app.use("/api/shops", shopRoutes);                      // F2 mở shop (TV1)
  app.use("/api/admin/shops", adminShopRoutes);           // F2 quản lý shop (TV1)
  app.use("/api/seller/products", sellerProductRoutes);   // F1 sản phẩm của người bán (TV1)
  app.use("/api/admin/storage", adminStorageRoutes);      // topic 01 + 06 trong app (TV1)
  app.use("/api/cart", cartRoutes);                       // F5 giỏ hàng (TV3)
  app.use("/api/products", productRoutes);                // F3 tìm kiếm & F4 chi tiết/đánh giá (TV2)
  app.use("/api/flash-sales", flashSaleRoutes);           // F8 flash sale (TV4)
  app.use("/api/admin/flash-sales", adminFlashSaleRoutes); // F8 quản lý flash sale (TV4)
  app.use("/api/stats", statsRoutes);                     // F9 thống kê (TV4)

  app.use("/api/orders", orderRoutes);
  app.use("/api/seller/orders", sellerOrderRoutes);
  app.use("/api/vouchers", voucherRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
