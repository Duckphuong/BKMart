import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { paginationSchema } from "../../utils/pagination.js";
import * as c from "./shops.controller.js";

const optionalText = (max) => z.string().trim().max(max).optional().transform((v) => v || undefined);

// /api/shops — người mua mở shop
export const shopRoutes = Router();
shopRoutes.post("/", requireAuth, requireRole("BUYER"), validate({
  body: z.object({
    name: z.string().trim().min(3, "Tên shop tối thiểu 3 ký tự").max(100),
    description: optionalText(1000),
    address: optionalText(255),
  }),
}), c.openShop);

// /api/admin/shops — admin quản lý shop
export const adminShopRoutes = Router();
adminShopRoutes.use(requireAuth, requireRole("ADMIN"));
adminShopRoutes.get("/", validate({
  query: paginationSchema.extend({
    status: z.enum(["ACTIVE", "LOCKED"]).optional(),
    q: optionalText(100),
    sort: z.enum(["newest", "revenue", "orders", "products", "name"]).default("newest"),
  }),
}), c.listShops);
adminShopRoutes.patch("/:id/status", validate({
  params: z.object({ id: z.coerce.number().int().positive() }),
  body: z.object({ status: z.enum(["ACTIVE", "LOCKED"]) }),
}), c.setShopStatus);
