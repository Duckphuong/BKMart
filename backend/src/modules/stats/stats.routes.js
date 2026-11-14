// /api/stats — F9 (TV4): thống kê doanh thu, sản phẩm bán chạy, top shop, khách chưa từng mua.
import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { rangeQuery, topQuery, inactiveBuyersQuery } from "./stats.schema.js";
import * as c from "./stats.controller.js";

const router = Router();
router.use(requireAuth);

// Admin: toàn sàn
router.get("/admin/summary", requireRole("ADMIN"), c.adminSummary);
router.get("/admin/revenue", requireRole("ADMIN"), validate({ query: rangeQuery }), c.adminRevenue);
router.get("/admin/top-products", requireRole("ADMIN"), validate({ query: topQuery }), c.adminTopProducts);
router.get("/admin/top-shops", requireRole("ADMIN"), validate({ query: topQuery }), c.adminTopShops);
router.get("/admin/inactive-buyers", requireRole("ADMIN"), validate({ query: inactiveBuyersQuery }), c.adminInactiveBuyers);

// Seller: chỉ shop của mình
router.get("/shop/summary", requireRole("SELLER"), c.shopSummary);
router.get("/shop/revenue", requireRole("SELLER"), validate({ query: rangeQuery }), c.shopRevenue);
router.get("/shop/top-products", requireRole("SELLER"), validate({ query: topQuery }), c.shopTopProducts);

export default router;
