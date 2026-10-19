import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

// Header: Authorization: Bearer <token>
// Sau middleware: req.user = { id, role, shopId, email, fullName }
function readUser(req) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  try {
    const p = jwt.verify(token, env.jwtSecret);
    return { id: p.sub, role: p.role, shopId: p.shopId ?? null, email: p.email, fullName: p.name };
  } catch {
    throw HttpError.unauthorized("Phiên đăng nhập không hợp lệ hoặc đã hết hạn");
  }
}

export const requireAuth = (req, _res, next) => {
  const user = readUser(req);
  if (!user) return next(HttpError.unauthorized());
  req.user = user;
  next();
};

/** Không bắt buộc đăng nhập, nhưng nếu có token thì gắn req.user */
export const optionalAuth = (req, _res, next) => {
  req.user = readUser(req);
  next();
};

/** requireRole("ADMIN") hoặc requireRole("SELLER", "ADMIN"). Phải đặt sau requireAuth. */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user?.role)) return next(HttpError.forbidden());
  next();
};
