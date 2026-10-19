// /api/seller/products — F1 (TV1). Chỉ SELLER; shopId lấy từ JWT nên không sửa được sản phẩm của shop khác.
import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { productBody, listQuery, idParams, statusBody, suggestionQuery } from "./seller-products.schema.js";
import * as c from "./seller-products.controller.js";

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

router.get("/", validate({ query: listQuery }), c.list);
router.get("/attribute-suggestions", validate({ query: suggestionQuery }), c.suggestions);
router.get("/:id", validate({ params: idParams }), c.getOne);
router.post("/", validate({ body: productBody }), c.create);
router.put("/:id", validate({ params: idParams, body: productBody }), c.update);
router.patch("/:id/status", validate({ params: idParams, body: statusBody }), c.setStatus);
router.delete("/:id", validate({ params: idParams }), c.remove);

export default router;
