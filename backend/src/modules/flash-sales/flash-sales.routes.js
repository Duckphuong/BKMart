// F8 · Flash sale (TV4)
//   /api/flash-sales        GET /current, GET /:id, POST /:id/buy
//   /api/admin/flash-sales  GET /, POST /, DELETE /:id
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
