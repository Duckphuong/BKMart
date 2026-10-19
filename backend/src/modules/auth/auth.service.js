// Service: logic nghiệp vụ. Gọi repository, ném HttpError khi vi phạm quy tắc.
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { HttpError } from "../../utils/http-error.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./auth.repository.js";

/** Bỏ password_hash, chỉ trả những trường an toàn cho client */
export const toPublicUser = (u) => ({
  id: u.userId, email: u.email, fullName: u.fullName, phone: u.phone, role: u.role,
  shop: u.shopId ? { id: u.shopId, name: u.shopName } : null, createdAt: u.createdAt,
});

function signToken(u) {
  return jwt.sign(
    { sub: u.userId, role: u.role, shopId: u.shopId ?? null, email: u.email, name: u.fullName },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export async function register({ email, password, fullName, phone }) {
  if (await repo.findByEmail(email)) throw HttpError.conflict("Email đã được sử dụng");
  const passwordHash = await bcrypt.hash(password, 10);
  const userId = await repo.insertUser({ email, passwordHash, fullName, phone });
  const user = await repo.findById(userId);
  logActivity(userId, "REGISTER");
  return { token: signToken(user), user: toPublicUser(user) };
}

export async function login({ email, password }) {
  const user = await repo.findByEmail(email);
  // Cùng 1 thông báo cho "sai email" và "sai mật khẩu" để không lộ email nào đã đăng ký
  if (!user || !(await bcrypt.compare(password, user.passwordHash)))
    throw HttpError.unauthorized("Email hoặc mật khẩu không đúng");
  if (user.status === "LOCKED") throw HttpError.forbidden("Tài khoản đã bị khóa");
  logActivity(user.userId, "LOGIN");
  return { token: signToken(user), user: toPublicUser(user) };
}

/** Cấp lại token khi role/shop thay đổi (vd vừa mở shop: BUYER -> SELLER) */
export async function issueSession(userId) {
  const user = await repo.findById(userId);
  if (!user) throw HttpError.notFound("Tài khoản không tồn tại");
  return { token: signToken(user), user: toPublicUser(user) };
}

export async function me(userId) {
  const user = await repo.findById(userId);
  if (!user) throw HttpError.notFound("Tài khoản không tồn tại");
  return toPublicUser(user);
}
