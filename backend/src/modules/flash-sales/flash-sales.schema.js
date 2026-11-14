import { z } from "zod";
import { paginationSchema } from "../../utils/pagination.js";

const optionalText = (max) => z.string().trim().max(max).optional().transform((v) => v || undefined);

export const flashSaleIdParams = z.object({
  id: z.coerce.number().int().positive(),
});

/** Thông tin giao hàng khi mua flash sale. Bỏ trống tên/SĐT thì lấy trong tài khoản. */
export const buyBody = z.object({
  receiverName: optionalText(100),
  receiverPhone: z.string().trim().regex(/^0\d{9,10}$/, "Số điện thoại không hợp lệ").optional(),
  shippingAddress: z.string().trim().min(5, "Địa chỉ giao hàng tối thiểu 5 ký tự").max(300),
  paymentMethod: z.enum(["COD", "BANK", "EWALLET"]).default("COD"),
});

export const adminListQuery = paginationSchema.extend({
  status: z.enum(["RUNNING", "UPCOMING", "ENDED"]).optional(),
});

export const createFlashSaleBody = z.object({
  productId: z.coerce.number().int().positive("Chọn sản phẩm"),
  salePrice: z.coerce.number().int("Giá phải là số nguyên").positive("Giá sale phải lớn hơn 0"),
  quantity: z.coerce.number().int().min(1, "Tối thiểu 1 suất").max(10000, "Tối đa 10.000 suất"),
  startAt: z.coerce.date({ invalid_type_error: "Thời gian bắt đầu không hợp lệ" }),
  endAt: z.coerce.date({ invalid_type_error: "Thời gian kết thúc không hợp lệ" }),
}).refine((v) => v.endAt > v.startAt, { path: ["endAt"], message: "Kết thúc phải sau thời gian bắt đầu" });
