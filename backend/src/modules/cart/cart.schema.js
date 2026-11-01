import { z } from "zod";

export const productParams = z.object({
  productId: z.coerce.number().int().positive(),
});

export const addItemBody = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int("Số lượng phải là số nguyên").min(1, "Số lượng tối thiểu là 1").max(999).default(1),
});

export const updateItemBody = z.object({
  quantity: z.coerce.number().int("Số lượng phải là số nguyên").min(1, "Số lượng tối thiểu là 1").max(999).optional(),
  selected: z.boolean().optional(),
}).refine((value) => value.quantity !== undefined || value.selected !== undefined, {
  message: "Cần gửi quantity hoặc selected",
});
