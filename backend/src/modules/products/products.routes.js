// /api/products — F3 & F4 (TV2): tìm kiếm, lọc sản phẩm, chi tiết sản phẩm và đánh giá.
import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { optionalAuth, requireAuth } from "../../middlewares/auth.js";
import {
  searchProductsQuery,
  productIdParams,
  listReviewsQuery,
  createReviewBody,
} from "./products.schema.js";
import * as c from "./products.controller.js";

const router = Router();

router.get("/", optionalAuth, validate({ query: searchProductsQuery }), c.search);
router.get("/:id", optionalAuth, validate({ params: productIdParams }), c.getOne);
router.get("/:id/reviews", validate({ params: productIdParams, query: listReviewsQuery }), c.listReviews);
router.post("/:id/reviews", requireAuth, validate({ params: productIdParams, body: createReviewBody }), c.createReview);

export default router;
