import { createHash } from "node:crypto";
import { withTransaction } from "../../db/oracle.js";
import { HttpError } from "../../utils/http-error.js";
import { paged } from "../../utils/pagination.js";
import * as repo from "./orders.repository.js";
import * as cartRepo from "./cart-cleanup.repository.js";

function fingerprint(input) {
  const { requestId, ...body } = input;
  return createHash("sha256").update(JSON.stringify({
    ...body,
    productIds: body.productIds ? [...body.productIds].sort((a, b) => a - b) : null,
    vouchers: [...body.vouchers].sort((a, b) => a.shopId - b.shopId),
  })).digest("hex");
}

async function cleanCommittedCart(record, conn = null) {
  const items = typeof record.itemsJson === "string" ? JSON.parse(record.itemsJson) : record.itemsJson;
  await cartRepo.removePurchasedItems(record.buyerId, items);
  await repo.markCleaned(record.buyerId, record.checkoutId, conn);
}

/** Durable Oracle outbox: may be invoked by several workers; $pull is idempotent. */
export async function reconcileCartCleanup(buyerId, conn = null) {
  const pending = await repo.pendingCleanups(buyerId, conn);
  let cleaned = 0;
  const failures = [];
  for (const record of pending) {
    try { await cleanCommittedCart(record, conn); cleaned++; }
    catch (err) {
      failures.push({ checkoutId: record.checkoutId, message: err.message });
      console.error(`[cart cleanup ${record.checkoutId}]`, err.message);
    }
  }
  return { cleaned, pending: failures.length, failures };
}

function stockConflict(product, quantity) {
  return HttpError.conflict(`Không đủ tồn kho cho “${product.name}” (còn ${product.stock}, cần ${quantity})`, {
    productId: product.productId, productName: product.name, stock: product.stock, requestedQuantity: quantity,
  });
}

export async function checkout(buyerId, input) {
  const hash = fingerprint(input);
  const committed = await withTransaction(async (conn) => {
    if (!await repo.lockBuyer(conn, buyerId)) throw HttpError.forbidden("Tài khoản không hoạt động");
    const existing = await repo.findCheckout(conn, buyerId, input.requestId);
    if (existing) {
      if (existing.requestHash !== hash)
        throw HttpError.conflict("requestId đã dùng cho nội dung khác; hãy tạo requestId mới");
      return { response: JSON.parse(existing.responseJson), record: existing, replayed: true };
    }

    // A new key must not buy a previously committed but not-yet-cleaned cart again.
    const cleanup = await reconcileCartCleanup(buyerId, conn);
    if (cleanup.pending) throw new HttpError(503, "CART_CLEANUP_PENDING",
      "Đơn trước đã được tạo. Giỏ hàng đang được đồng bộ, vui lòng thử lại sau.");

    const cart = await cartRepo.findCartSnapshot(buyerId);
    const selected = (cart?.items ?? []).filter((item) => item.selected !== false);
    const selectedIds = new Set(selected.map((item) => item.productId));
    if (input.productIds?.some((id) => !selectedIds.has(id)))
      throw HttpError.conflict("Có sản phẩm không còn được chọn trong giỏ hàng; vui lòng kiểm tra lại");
    const wanted = input.productIds ? new Set(input.productIds) : null;
    const snapshot = selected.filter((item) => !wanted || wanted.has(item.productId));
    if (!snapshot.length) throw HttpError.badRequest("Chọn ít nhất một sản phẩm trong giỏ hàng");
    if (snapshot.length > 100) throw HttpError.badRequest("Mỗi lần thanh toán tối đa 100 sản phẩm");
    const snapshotIds = new Set();
    for (const item of snapshot) {
      if (!Number.isInteger(item.productId) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 999 || snapshotIds.has(item.productId))
        throw HttpError.conflict("Giỏ hàng có dữ liệu không hợp lệ; vui lòng cập nhật lại");
      snapshotIds.add(item.productId);
    }

    await repo.insertCheckout(conn, buyerId, input.requestId, hash, snapshot);
    const byShop = new Map();
    // Deterministic product order avoids inverse-lock deadlocks across checkouts/cancel.
    for (const saved of [...snapshot].sort((a, b) => a.productId - b.productId)) {
      const product = await repo.lockProduct(conn, saved.productId);
      if (!product) throw HttpError.conflict(`Sản phẩm #${saved.productId} không còn tồn tại`, { productId: saved.productId });
      if (product.status !== "ACTIVE") throw HttpError.conflict(`“${product.name}” đã ngừng bán`, { productId: saved.productId });
      if (!byShop.has(product.shopId)) {
        const shop = await repo.findShop(conn, product.shopId);
        if (shop?.status !== "ACTIVE") throw HttpError.conflict(`Shop của “${product.name}” hiện không hoạt động`);
        byShop.set(product.shopId, { ...shop, items: [], subtotal: 0 });
      }
      const shop = byShop.get(product.shopId);
      shop.items.push({ ...product, quantity: saved.quantity });
      shop.subtotal += product.price * saved.quantity;
      if (!Number.isSafeInteger(shop.subtotal) || shop.subtotal > 99_999_999_999_999)
        throw HttpError.conflict("Giá trị đơn hàng vượt giới hạn; vui lòng chia nhỏ giỏ hàng");
    }
    if (input.vouchers.some((v) => !byShop.has(v.shopId)))
      throw HttpError.badRequest("Voucher phải thuộc shop đang thanh toán");
    // Lock shared/platform vouchers in the same code order across all buyers.
    const vouchers = new Map();
    for (const code of [...new Set(input.vouchers.map((v) => v.code))].sort())
      vouchers.set(code, await repo.lockVoucher(conn, code));

    const orders = [];
    for (const shop of [...byShop.values()].sort((a, b) => a.shopId - b.shopId)) {
      const code = input.vouchers.find((v) => v.shopId === shop.shopId)?.code;
      const voucher = code ? vouchers.get(code) : null;
      let discount = 0;
      if (code) {
        if (!voucher || (voucher.shopId !== null && voucher.shopId !== shop.shopId) || !voucher.inDate || shop.subtotal < voucher.minOrderValue)
          throw HttpError.conflict(`Voucher ${code} không hợp lệ cho shop ${shop.name}`);
        const used = await repo.useVoucher(conn, voucher.voucherId);
        if (used.rowsAffected !== 1) throw HttpError.conflict(`Voucher ${code} đã hết lượt hoặc hết hạn`);
        discount = voucher.discountType === "PERCENT"
          ? Number(BigInt(shop.subtotal) * BigInt(voucher.discountValue) / 100n) : voucher.discountValue;
        if (voucher.maxDiscount !== null) discount = Math.min(discount, voucher.maxDiscount);
        discount = Math.min(discount, shop.subtotal);
      }
      const orderId = await repo.insertOrder(conn, {
        buyerId, shopId: shop.shopId, voucherId: voucher?.voucherId ?? null,
        subtotal: shop.subtotal, discount, total: shop.subtotal - discount,
        receiverName: input.receiverName, receiverPhone: input.receiverPhone,
        shippingAddress: input.shippingAddress, note: input.note || null,
      });
      for (const item of shop.items) {
        const result = await repo.reserveStock(conn, item.productId, item.quantity);
        if (result.rowsAffected !== 1) throw stockConflict(item, item.quantity);
        await repo.insertItem(conn, orderId, item);
      }
      await repo.insertPayment(conn, orderId, input.paymentMethod, shop.subtotal - discount);
      orders.push(await repo.orderDetail(conn, orderId));
    }
    const response = { checkoutId: input.requestId, orders };
    await repo.finishCheckout(conn, buyerId, input.requestId, response);
    return { response, record: { buyerId, checkoutId: input.requestId, itemsJson: snapshot }, replayed: false };
  });

  // From this point Oracle is committed. A Mongo failure must never report checkout failure.
  let cartCleanupPending = false;
  if (committed.record.cleanupDone !== 1) {
    try { await cleanCommittedCart(committed.record); }
    catch (err) {
      cartCleanupPending = true;
      console.error(`[checkout ${input.requestId}: committed, cart cleanup pending]`, err.message);
    }
  }
  return { ...committed.response, cartCleanupPending, replayed: committed.replayed };
}

export async function listBuyerOrders(buyerId, filters) {
  const { items, total } = await repo.listOrders({ ...filters, buyerId });
  return paged(items, total, filters);
}

export async function getBuyerOrder(buyerId, orderId) {
  const order = await repo.orderDetail(null, orderId, buyerId);
  if (!order) throw HttpError.notFound("Không tìm thấy đơn hàng của bạn");
  return order;
}

export async function cancelOrder(buyerId, orderId) {
  return withTransaction(async (conn) => {
    const order = await repo.lockOrder(conn, orderId, buyerId);
    if (!order) throw HttpError.notFound("Không tìm thấy đơn hàng của bạn");
    if (order.status !== "PENDING") throw HttpError.conflict("Chỉ có thể hủy đơn đang chờ xác nhận (PENDING)");
    const items = await repo.orderItems(conn, orderId);
    for (const item of items) {
      const restored = await repo.restoreStock(conn, item.productId, item.quantity);
      if (restored.rowsAffected !== 1) throw HttpError.conflict("Tồn kho không nhất quán; thao tác hủy đã được rollback");
    }
    // Same product -> voucher lock order as checkout.
    if (order.voucherId) {
      const restored = await repo.restoreVoucher(conn, order.voucherId);
      if (restored.rowsAffected !== 1) throw HttpError.conflict("Lượt dùng voucher không nhất quán; thao tác hủy đã được rollback");
    }
    for (const item of items.filter((x) => x.flashSaleId).sort((a, b) => a.flashSaleId - b.flashSaleId))
      await repo.restoreFlashSale(conn, orderId, buyerId, item.flashSaleId, item.quantity);
    await repo.cancelPayment(conn, orderId);
    await repo.setStatus(conn, orderId, "CANCELLED");
    return repo.orderDetail(conn, orderId, buyerId);
  });
}

async function activeSellerShop(ownerId) {
  const shop = await repo.sellerShop(ownerId);
  if (!shop || shop.status !== "ACTIVE") throw HttpError.forbidden("Bạn chưa có shop đang hoạt động");
  return shop;
}

export async function listSellerOrders(ownerId, filters) {
  const shop = await activeSellerShop(ownerId);
  const { items, total } = await repo.listOrders({ ...filters, shopId: shop.shopId });
  return paged(items, total, filters);
}

const NEXT = { PENDING: "CONFIRMED", CONFIRMED: "SHIPPING", SHIPPING: "DELIVERED" };
export async function updateSellerStatus(ownerId, orderId, status) {
  const shop = await activeSellerShop(ownerId);
  return withTransaction(async (conn) => {
    const order = await repo.lockOrder(conn, orderId, null, shop.shopId);
    if (!order) throw HttpError.notFound("Không tìm thấy đơn hàng thuộc shop của bạn");
    if (NEXT[order.status] !== status) throw HttpError.conflict(`Không thể chuyển ${order.status} → ${status}`);
    await repo.setStatus(conn, orderId, status);
    if (status === "DELIVERED") await repo.collectCod(conn, orderId);
    return repo.orderDetail(conn, orderId, null, shop.shopId);
  });
}

export const availableVouchers = (filters) => repo.availableVouchers(filters).then((items) => ({ items }));
