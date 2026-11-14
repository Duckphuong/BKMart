// F9 · Thống kê (TV4)
//   /api/stats/admin/summary | revenue | top-products | top-shops | inactive-buyers   (ADMIN)
//   /api/stats/shop/summary  | revenue | top-products                               (SELLER)
import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { paginationSchema } from "../../utils/pagination.js";
import * as s from "./stats.service.js";

// ?from=2026-01&to=2026-10 (tháng, tính cả 2 đầu) hoặc ?months=6
const month = z.string().regex(/^\d{4}-\d{2}$/, "Định dạng YYYY-MM").transform((v) => new Date(`${v}-01T00:00:00`)).optional();
const rangeQuery = z.object({
  from: month,
  to: month,
  months: z.coerce.number().int().min(1).max(36).default(12),
});
const topQuery = rangeQuery.extend({ limit: z.coerce.number().int().min(1).max(50).default(10) });

const h = (fn) => async (req, res) => res.json(await fn(req));

const router = Router();
router.use(requireAuth);

router.get("/admin/summary", requireRole("ADMIN"), h(() => s.adminSummary()));
router.get("/admin/revenue", requireRole("ADMIN"), validate({ query: rangeQuery }), h((req) => s.adminRevenue(req.valid.query)));
router.get("/admin/top-products", requireRole("ADMIN"), validate({ query: topQuery }), h((req) => s.adminTopProducts(req.valid.query)));
router.get("/admin/top-shops", requireRole("ADMIN"), validate({ query: topQuery }), h((req) => s.adminTopShops(req.valid.query)));
router.get("/admin/inactive-buyers", requireRole("ADMIN"), validate({ query: paginationSchema }), h((req) => s.adminInactiveBuyers(req.valid.query)));

router.get("/shop/summary", requireRole("SELLER"), h((req) => s.shopSummary(req.user)));
router.get("/shop/revenue", requireRole("SELLER"), validate({ query: rangeQuery }), h((req) => s.shopRevenue(req.user, req.valid.query)));
router.get("/shop/top-products", requireRole("SELLER"), validate({ query: topQuery }), h((req) => s.shopTopProducts(req.user, req.valid.query)));

export default router;
