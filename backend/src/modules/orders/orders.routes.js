import { Router } from "express";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { validate } from "../../middlewares/validate.js";
import { checkoutBody, orderFilters, orderParams, statusBody, voucherFilters } from "./orders.schema.js";
import * as c from "./orders.controller.js";

export const orderRoutes = Router();
orderRoutes.use(requireAuth);
orderRoutes.post("/checkout", validate({ body: checkoutBody }), c.checkout);
orderRoutes.get("/", validate({ query: orderFilters }), c.listBuyer);
orderRoutes.get("/:id", validate({ params: orderParams }), c.detail);
orderRoutes.post("/:id/cancel", validate({ params: orderParams }), c.cancel);

export const sellerOrderRoutes = Router();
sellerOrderRoutes.use(requireAuth, requireRole("SELLER"));
sellerOrderRoutes.get("/", validate({ query: orderFilters }), c.listSeller);
sellerOrderRoutes.patch("/:id/status", validate({ params: orderParams, body: statusBody }), c.setStatus);

export const voucherRoutes = Router();
voucherRoutes.use(requireAuth);
voucherRoutes.get("/available", validate({ query: voucherFilters }), c.vouchers);
