import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { requireAuth } from "../../middlewares/auth.js";
import { registerSchema, loginSchema } from "./auth.schema.js";
import * as c from "./auth.controller.js";

const router = Router();

router.post("/register", validate({ body: registerSchema }), c.register);
router.post("/login", validate({ body: loginSchema }), c.login);
router.get("/me", requireAuth, c.me);

export default router;
