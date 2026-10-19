import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import * as c from "./categories.controller.js";

const router = Router();

const idParams = z.object({ id: z.coerce.number().int().positive() });
const categoryBody = z.object({
  name: z.string().trim().min(2, "Tên danh mục tối thiểu 2 ký tự").max(100),
  slug: z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Slug chỉ gồm chữ thường không dấu, số và dấu -").max(120).optional().or(z.literal("").transform(() => undefined)),
  parentId: z.coerce.number().int().positive().nullable().optional(),
});

// Public: menu danh mục ở trang chủ
router.get("/", c.getTree);
router.get("/:slug", validate({ params: z.object({ slug: z.string().regex(/^[a-z0-9-]+$/) }) }), c.getBySlug);

// F2 (TV1): quản trị danh mục, chỉ ADMIN
router.post("/", requireAuth, requireRole("ADMIN"), validate({ body: categoryBody }), c.create);
router.put("/:id", requireAuth, requireRole("ADMIN"), validate({ params: idParams, body: categoryBody }), c.update);
router.delete("/:id", requireAuth, requireRole("ADMIN"), validate({ params: idParams }), c.remove);

export default router;
