// F1 (TV1) — người bán quản lý sản phẩm.
//
// GHI ĐỒNG THỜI 2 DBMS (Oracle + MongoDB): không có transaction phân tán chung cho cả 2 bên, nên dùng thứ tự:
//   1. Mở transaction Oracle, ghi PRODUCTS nhưng CHƯA COMMIT
//   2. Ghi MongoDB
//   3. COMMIT Oracle
// - Lỗi ở bước 1 hoặc 2: Oracle ROLLBACK, Mongo chưa ghi gì (hoặc ghi lỗi) -> không lệch dữ liệu.
// - Lỗi ở bước 3 (hiếm): Mongo đã ghi -> chạy "bù trừ" (compensation): xóa/khôi phục document Mongo.
// Đây là ví dụ cho phần kết luận polyglot trong báo cáo: nhất quán giữa 2 DB phải tự lo ở tầng ứng dụng.
import { withTransaction } from "../../db/oracle.js";
import { HttpError } from "../../utils/http-error.js";
import { paged, toOffset } from "../../utils/pagination.js";
import { logActivity } from "../activity/activity.repository.js";
import { requireActiveShop } from "../shops/shops.service.js";
import * as repo from "./seller-products.repository.js";

const placeholderImage = (seed) => `https://picsum.photos/seed/bkmart-new-${seed}/400/400`;

const skuPart = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/[^a-z0-9]+/gi, "").toUpperCase();

function buildDetails(productId, shopId, input) {
  const seen = new Set();
  const variants = input.variants.map((v) => {
    const sku = v.sku || `${productId}-${Object.values(v.options).map(skuPart).join("-")}`;
    if (seen.has(sku)) throw HttpError.badRequest(`Biến thể bị trùng: ${sku}`);
    seen.add(sku);
    // Giỏ hàng/ORDER_ITEMS chưa lưu phân loại nên đơn luôn tính theo PRODUCTS.price -> ép priceDelta = 0
    // để giá hiển thị và giá thu tiền luôn khớp (kể cả khi gọi API trực tiếp).
    return { sku, options: v.options, priceDelta: 0 };
  });
  return {
    productId, shopId,
    description: input.description,
    attributes: input.attributes,
    images: input.images,
    variants,
    tags: [...new Set(input.tags.map((t) => t.toLowerCase()))],
    updatedAt: new Date(),
  };
}

async function checkCategory(categoryId) {
  if (!(await repo.isLeafCategory(categoryId)))
    throw HttpError.badRequest("Danh mục không tồn tại hoặc không phải danh mục cấp cuối", [{ field: "categoryId", message: "Hãy chọn danh mục cấp cuối" }]);
}

const toItem = ({ totalCount, ...r }) => r;

export async function list(shopId, filters) {
  const [rows, summary] = await Promise.all([
    repo.search({ shopId, ...filters, ...toOffset(filters) }),
    repo.summary(shopId),
  ]);
  return { ...paged(rows.map(toItem), rows[0]?.totalCount ?? 0, filters), summary };
}

export async function getOne(shopId, productId) {
  const product = await repo.findOwned(productId, shopId);
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm trong shop của bạn");
  const details = await repo.findDetails(productId);
  return { ...product, details: details ?? { description: "", attributes: {}, images: [], variants: [], tags: [] } };
}

export async function create(user, input) {
  await requireActiveShop(user.shopId);
  await checkCategory(input.categoryId);
  let mongoWritten = null;
  try {
    const productId = await withTransaction(async (conn) => {
      const id = await repo.insertProduct(conn, {
        ...input, shopId: user.shopId,
        thumbnailUrl: input.thumbnailUrl || input.images[0] || placeholderImage(Date.now()),
      });
      await repo.upsertDetails(buildDetails(id, user.shopId, input)); // bước 2: Mongo
      mongoWritten = id;
      return id;                                                     // bước 3: withTransaction COMMIT
    });
    logActivity(user.id, "CREATE_PRODUCT", { productId });
    return getOne(user.shopId, productId);
  } catch (err) {
    if (mongoWritten) await repo.deleteDetails(mongoWritten).catch(() => {}); // bù trừ
    throw err;
  }
}

export async function update(user, productId, input) {
  await requireActiveShop(user.shopId);
  await checkCategory(input.categoryId);
  const before = await repo.findDetails(productId); // giữ bản cũ để khôi phục nếu COMMIT lỗi
  let mongoWritten = false;
  try {
    await withTransaction(async (conn) => {
      const changed = await repo.updateProduct(conn, productId, user.shopId, {
        ...input, thumbnailUrl: input.thumbnailUrl || input.images[0] || placeholderImage(productId),
      });
      if (!changed) throw HttpError.notFound("Không tìm thấy sản phẩm trong shop của bạn");
      await repo.upsertDetails(buildDetails(productId, user.shopId, input));
      mongoWritten = true;
    });
  } catch (err) {
    if (mongoWritten) await (before ? repo.upsertDetails(before) : repo.deleteDetails(productId)).catch(() => {});
    throw err;
  }
  logActivity(user.id, "UPDATE_PRODUCT", { productId });
  return getOne(user.shopId, productId);
}

export async function setStatus(user, productId, status) {
  await requireActiveShop(user.shopId);
  const product = await repo.findOwned(productId, user.shopId);
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm trong shop của bạn");
  if (product.status === "BANNED") throw HttpError.forbidden("Sản phẩm đã bị quản trị viên cấm bán");
  await repo.updateStatus(productId, user.shopId, status);
  return { productId, status };
}

export async function remove(user, productId) {
  await requireActiveShop(user.shopId);
  const product = await repo.findOwned(productId, user.shopId);
  if (!product) throw HttpError.notFound("Không tìm thấy sản phẩm trong shop của bạn");
  // Đã có người mua -> phải giữ lại để lịch sử đơn hàng còn đúng. FK ORDER_ITEMS cũng sẽ chặn (ORA-02292).
  if (product.orderItemCount > 0 || product.flashSaleCount > 0)
    throw HttpError.conflict(`Sản phẩm đã có ${product.orderItemCount} lượt mua${product.flashSaleCount ? " và có flash sale" : ""}, chỉ có thể ẩn chứ không xóa được`);

  const before = await repo.findDetails(productId);
  let mongoWritten = false;
  try {
    await withTransaction(async (conn) => {
      await repo.deleteProduct(conn, productId, user.shopId);
      await repo.deleteDetails(productId);
      mongoWritten = true;
    });
  } catch (err) {
    if (mongoWritten && before) await repo.upsertDetails(before).catch(() => {});
    throw err;
  }
  await repo.removeFromCarts(productId); // không bắt buộc nhất quán tuyệt đối: giỏ hàng chỉ là dữ liệu tạm
  logActivity(user.id, "DELETE_PRODUCT", { productId, name: product.name });
}

export async function suggestions(categoryId) {
  const ids = await repo.productIdsInCategory(categoryId);
  if (!ids.length) return { attributes: [], variantOptions: [] };
  return repo.attributeSuggestions(ids);
}
