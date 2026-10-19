import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.js";
import * as c from "./categories.controller.js";

const router = Router();

// Public: menu danh mục ở trang chủ
router.get("/", c.getTree);
router.get("/:slug", validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-]+$/) }) }), c.getBySlug);

// Các API quản trị danh mục (thêm/sửa/xóa) thuộc chức năng F2 (TV1).

export default router;
