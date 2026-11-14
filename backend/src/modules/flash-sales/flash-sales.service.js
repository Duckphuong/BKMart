import { withTransaction } from "../../db/oracle.js";
import { HttpError } from "../../utils/http-error.js";
import { paged, toOffset } from "../../utils/pagination.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./flash-sales.repository.js";

const shape = ({ purchased, ...r }) => ({ ...r, remaining: Math.max(0, r.quantity - r.sold), purchased: purchased === 1 || purchased === true });

export async function getCurrent(user) {
  const rows = (await repo.findCurrent(user?.id)).map(shape);
  return {
    serverTime: new Date().toISOString(),
    running: rows.filter((r) => r.status === "RUNNING"),
    upcoming: rows.filter((r) => r.status === "UPCOMING"),
  };
}

export async function getOne(id, user) {
  const sale = await repo.findById(id);
  if (!sale) throw HttpError.notFound("Không tìm thấy đợt flash sale");
  const purchased = user ? Boolean(await repo.hasPurchased(id, user.id)) : false;
  return shape({ ...sale, purchased });
}

/**
 * F8 — Mua 1 suất flash sale. Mọi bước nằm trong CÙNG 1 transaction Oracle:
 *   giữ suất (sold+1 có điều kiện) -> trừ kho -> ORDERS -> ORDER_ITEMS -> PAYMENTS -> FLASH_SALE_PURCHASES
 * Bước nào lỗi (hết suất, hết kho, đã mua rồi) -> ROLLBACK toàn bộ, không còn bản ghi rác.
 */
export async function buy(user, id, body) {
  if (user.role !== "BUYER") throw HttpError.forbidden("Chỉ tài khoản người mua mới mua được flash sale");
  const sale = await repo.findById(id);
  if (!sale) throw HttpError.notFound("Không tìm thấy đợt flash sale");
  if (sale.status === "UPCOMING") throw HttpError.badRequest("Đợt flash sale chưa bắt đầu");
  if (sale.status === "ENDED") throw HttpError.badRequest("Đợt flash sale đã kết thúc");
  // Kiểm tra sớm để báo lỗi dễ hiểu; PK flash_sale_purchases mới là chốt chặn thật khi 2 request trùng nhau
  if (await repo.hasPurchased(id, user.id)) throw HttpError.conflict("Bạn đã mua suất của đợt flash sale này rồi");

  const profile = await repo.findUser(user.id);
  const receiverName = body.receiverName || profile?.fullName;
  const receiverPhone = body.receiverPhone || profile?.phone;
  if (!receiverPhone)
    throw HttpError.badRequest("Dữ liệu không hợp lệ", [{ field: "receiverPhone", message: "Cần số điện thoại người nhận" }]);

  let orderId;
  try {
    orderId = await withTransaction(async (conn) => {
      if ((await repo.reserveSlot(conn, id)) === 0) throw HttpError.conflict("Đã hết suất flash sale");
      if ((await repo.takeStock(conn, sale.productId)) === 0) throw HttpError.conflict("Sản phẩm đã hết hàng trong kho");
      const newOrderId = await repo.insertOrder(conn, {
        buyerId: user.id, shopId: sale.shopId, subtotal: sale.salePrice,
        receiverName, receiverPhone, shippingAddress: body.shippingAddress,
        note: `Flash sale #${id}`,
      });
      await repo.insertOrderItem(conn, {
        orderId: newOrderId, productId: sale.productId, unitPrice: sale.salePrice,
        productName: sale.productName, flashSaleId: id,
      });
      await repo.insertPayment(conn, { orderId: newOrderId, method: body.paymentMethod, amount: sale.salePrice });
      await repo.insertPurchase(conn, { flashSaleId: id, userId: user.id, orderId: newOrderId });
      return newOrderId;
    });
  } catch (err) {
    if (err.errorNum === 1) throw HttpError.conflict("Bạn đã mua suất của đợt flash sale này rồi");
    throw err;
  }

  logActivity(user.id, "FLASH_SALE_BUY", { flashSaleId: id, orderId, productId: sale.productId });
  const after = await repo.findById(id);
  return { orderId, flashSale: shape({ ...after, purchased: true }) };
}

// ---------------- Admin ----------------
export async function adminList({ status, page, pageSize }) {
  const [rows, statusCounts] = await Promise.all([
    repo.adminList({ status, ...toOffset({ page, pageSize }) }),
    repo.adminCount(),
  ]);
  const total = status ? statusCounts[status] || 0 : Object.values(statusCounts).reduce((a, b) => a + b, 0);
  return { ...paged(rows.map(shape), total, { page, pageSize }), statusCounts };
}

export async function create(adminId, body) {
  const p = await repo.findProductForSale(body.productId);
  if (!p) throw HttpError.badRequest("Dữ liệu không hợp lệ", [{ field: "productId", message: "Không tìm thấy sản phẩm" }]);
  const errors = [];
  if (p.status !== "ACTIVE" || p.shopStatus !== "ACTIVE")
    errors.push({ field: "productId", message: "Sản phẩm hoặc shop không ở trạng thái hoạt động" });
  if (body.salePrice >= p.price)
    errors.push({ field: "salePrice", message: `Giá sale phải thấp hơn giá gốc (${p.price.toLocaleString("vi-VN")} ₫)` });
  if (body.quantity > p.stock) errors.push({ field: "quantity", message: `Số suất không được vượt tồn kho (${p.stock})` });
  if (body.endAt <= new Date()) errors.push({ field: "endAt", message: "Thời gian kết thúc phải ở tương lai" });
  if (errors.length) throw HttpError.badRequest("Dữ liệu không hợp lệ", errors);
  if (await repo.findOverlap(body.productId, body.startAt, body.endAt))
    throw HttpError.conflict("Sản phẩm đã có đợt flash sale khác trùng thời gian");

  const id = await repo.insertFlashSale(body);
  logActivity(adminId, "CREATE_FLASH_SALE", { flashSaleId: id, productId: body.productId });
  return shape(await repo.findById(id));
}

export async function remove(adminId, id) {
  if ((await repo.deleteFlashSale(id)) === 0) throw HttpError.conflict("Chỉ xóa được đợt flash sale chưa bán suất nào");
  logActivity(adminId, "DELETE_FLASH_SALE", { flashSaleId: id });
}
