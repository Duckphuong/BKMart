import { HttpError } from "../../utils/http-error.js";
import { logActivity } from "../activity/activity.repository.js";
import * as repo from "./cart.repository.js";
import { randomUUID } from "node:crypto";

function assertSellable(product, quantity) {
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm");
  if (product.productStatus !== "ACTIVE")
    throw HttpError.conflict("Sản phẩm hiện không còn được bán");
  if (product.shopStatus !== "ACTIVE")
    throw HttpError.conflict("Shop hiện không hoạt động");
  if (product.stock < 1)
    throw HttpError.conflict("Sản phẩm đã hết hàng", { productId: product.productId, stock: product.stock });
  if (quantity > 999)
    throw HttpError.conflict("Mỗi sản phẩm trong giỏ hàng tối đa 999 món", {
      productId: product.productId,
      requestedQuantity: quantity,
    });
  if (quantity > product.stock)
    throw HttpError.conflict(`Chỉ còn ${product.stock} sản phẩm trong kho`, {
      productId: product.productId,
      stock: product.stock,
      requestedQuantity: quantity,
    });
}

function availability(product, quantity) {
  if (!product) return [false, "Sản phẩm không còn tồn tại"];
  if (product.productStatus !== "ACTIVE") return [false, "Sản phẩm hiện không còn được bán"];
  if (product.shopStatus !== "ACTIVE") return [false, "Shop hiện không hoạt động"];
  if (product.stock < 1) return [false, "Sản phẩm đã hết hàng"];
  if (quantity > product.stock) return [false, `Chỉ còn ${product.stock} sản phẩm trong kho`];
  return [true, null];
}

/** Ghép cart MongoDB với giá/tồn kho hiện tại từ Oracle và gom item theo shop. */
async function hydrate(cart) {
  if (!cart) {
    return {
      shops: [],
      summary: { distinctItemCount: 0, itemCount: 0, selectedItemCount: 0, selectedQuantity: 0, selectedSubtotal: 0 },
      updatedAt: null,
    };
  }

  const products = await repo.findProducts(cart.items.map((item) => item.productId));
  const byProduct = new Map(products.map((product) => [product.productId, product]));
  const byShop = new Map();
  const summary = {
    distinctItemCount: cart.items.length,
    itemCount: 0,
    selectedItemCount: 0,
    selectedQuantity: 0,
    selectedSubtotal: 0,
  };

  for (const saved of cart.items) {
    const product = byProduct.get(saved.productId);
    const quantity = Number(saved.quantity);
    const [available, unavailableReason] = availability(product, quantity);
    const selected = Boolean(saved.selected ?? true) && available;
    const price = Number(product?.price ?? 0);
    const item = {
      productId: saved.productId,
      shopId: product?.shopId ?? saved.shopId,
      name: product?.name ?? `Sản phẩm #${saved.productId}`,
      price,
      stock: Number(product?.stock ?? 0),
      thumbnailUrl: product?.thumbnailUrl ?? null,
      productStatus: product?.productStatus ?? "DELETED",
      quantity,
      selected,
      available,
      unavailableReason,
      subtotal: price * quantity,
      addedAt: saved.addedAt ?? null,
    };

    const shopId = item.shopId;
    if (!byShop.has(shopId)) {
      byShop.set(shopId, {
        shopId,
        shopName: product?.shopName ?? `Shop #${shopId}`,
        shopStatus: product?.shopStatus ?? "DELETED",
        items: [],
      });
    }
    byShop.get(shopId).items.push(item);

    summary.itemCount += quantity;
    if (selected) {
      summary.selectedItemCount += 1;
      summary.selectedQuantity += quantity;
      summary.selectedSubtotal += item.subtotal;
    }
  }

  return { shops: [...byShop.values()], summary, updatedAt: cart.updatedAt };
}

export async function getCart(userId) {
  return hydrate(await repo.findCart(userId));
}

export async function addItem(userId, { productId, quantity }) {
  const product = await repo.findProduct(productId);
  assertSellable(product, quantity);
  await repo.ensureCart(userId);

  const addedAt = new Date();
  const pushed = await repo.pushItem(userId, {
    productId,
    shopId: product.shopId,
    quantity,
    selected: true,
    addedAt,
    revision: randomUUID(),
  });

  if (pushed.modifiedCount === 0) {
    const incremented = await repo.incrementItem(userId, productId, quantity, Math.min(product.stock, 999));
    if (incremented.modifiedCount === 0) {
      const cart = await repo.findCart(userId);
      const existing = cart?.items.find((item) => item.productId === productId);
      if (!existing) throw HttpError.conflict("Giỏ hàng vừa thay đổi, vui lòng thử lại");
      assertSellable(product, Number(existing.quantity) + quantity);
      throw HttpError.conflict("Giỏ hàng vừa thay đổi, vui lòng thử lại");
    }
  }

  logActivity(userId, "ADD_TO_CART", { productId, quantity });
  return { cart: await getCart(userId), created: pushed.modifiedCount === 1 };
}

export async function updateItem(userId, productId, changes) {
  const cart = await repo.findCart(userId);
  const current = cart?.items.find((item) => item.productId === productId);
  if (!current) throw HttpError.notFound("Sản phẩm không có trong giỏ hàng");

  // Bỏ chọn luôn được phép; thay số lượng hoặc chọn lại phải đối chiếu tồn kho Oracle.
  if (changes.quantity !== undefined || changes.selected === true) {
    const product = await repo.findProduct(productId);
    assertSellable(product, changes.quantity ?? Number(current.quantity));
  }

  const result = await repo.setItem(userId, productId, changes);
  if (result.matchedCount === 0) throw HttpError.notFound("Sản phẩm không có trong giỏ hàng");
  logActivity(userId, "UPDATE_CART", { productId, ...changes });
  return getCart(userId);
}

export async function removeItem(userId, productId) {
  const result = await repo.pullItem(userId, productId);
  if (result.modifiedCount === 0) throw HttpError.notFound("Sản phẩm không có trong giỏ hàng");
  logActivity(userId, "REMOVE_FROM_CART", { productId });
}
