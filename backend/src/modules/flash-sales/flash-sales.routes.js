// /api/flash-sales & /api/admin/flash-sales — F8 (TV4): xem đợt flash sale, mua 1 suất (Concurrency control),
// admin tạo/xóa đợt flash sale.
import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { optionalAuth, requireAuth, requireRole } from "../../middlewares/auth.js";
import { flashSaleIdParams, buyBody, adminListQuery, createFlashSaleBody } from "./flash-sales.schema.js";
import * as c from "./flash-sales.controller.js";

export const flashSaleRoutes = Router();
flashSaleRoutes.get("/current", optionalAuth, c.current);
flashSaleRoutes.get("/:id", optionalAuth, validate({ params: flashSaleIdParams }), c.getOne);
flashSaleRoutes.post("/:id/buy", requireAuth, validate({ params: flashSaleIdParams, body: buyBody }), c.buy);

export const adminFlashSaleRoutes = Router();
adminFlashSaleRoutes.use(requireAuth, requireRole("ADMIN"));
adminFlashSaleRoutes.get("/", validate({ query: adminListQuery }), c.adminList);
adminFlashSaleRoutes.post("/", validate({ body: createFlashSaleBody }), c.create);
adminFlashSaleRoutes.delete("/:id", validate({ params: flashSaleIdParams }), c.remove);
