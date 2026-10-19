import { z } from "zod";

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ").max(120),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự").max(72),
  fullName: z.string().trim().min(2, "Họ tên tối thiểu 2 ký tự").max(100),
  phone: z.string().trim().regex(/^0\d{9}$/, "Số điện thoại gồm 10 số, bắt đầu bằng 0").optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ"),
  password: z.string().min(1, "Vui lòng nhập mật khẩu"),
});
