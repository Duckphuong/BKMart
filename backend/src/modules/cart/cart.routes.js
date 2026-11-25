// /api/cart — F5 (TV3). Giỏ hàng là 1 document MongoDB cho mỗi người dùng.
import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.js";
import { validate } from "../../middlewares/validate.js";
import { addItemBody, productParams, updateItemBody } from "./cart.schema.js";
import * as c from "./cart.controller.js";

const router = Router();
router.use(requireAuth);

router.get("/", c.getCart);
router.post("/items", validate({ body: addItemBody }), c.addItem);
router.patch("/items/:productId", validate({ params: productParams, body: updateItemBody }), c.updateItem);
router.delete("/items/:productId", validate({ params: productParams }), c.removeItem);

export default router;
