// /api/admin/storage — TV1 (topic 01 + 06 trong ứng dụng). Chỉ ADMIN.
import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.js";
import { requireAuth, requireRole } from "../../middlewares/auth.js";
import { BACKUP_TYPES, FLASHBACK_TABLES } from "./admin-storage.service.js";
import * as c from "./admin-storage.controller.js";

const router = Router();
router.use(requireAuth, requireRole("ADMIN"));

router.get("/", c.overview);
router.get("/backups", c.listBackups);
router.post("/backups", validate({ body: z.object({ type: z.enum(BACKUP_TYPES) }) }), c.startBackup);
router.get("/flashback", validate({
  query: z.object({
    table: z.string().toUpperCase().pipe(z.enum(FLASHBACK_TABLES)),
    minutesAgo: z.coerce.number().int().min(1, "Tối thiểu 1 phút").max(60, "Tối đa 60 phút"),
  }),
}), c.flashback);

export default router;
