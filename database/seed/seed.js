// =====================================================================
// BKMart — sinh dữ liệu mẫu cho cả Oracle và MongoDB.
// Dùng: npm run db:seed   (ở thư mục gốc; cần chạy db:schema trước ít nhất 1 lần)
//
// - Xóa sạch dữ liệu cũ, reset IDENTITY về 1 => chạy lại luôn ra cùng một bộ dữ liệu (faker.seed).
// - Toàn bộ phần Oracle chạy trong 1 transaction, chỉ COMMIT khi mọi thứ thành công.
// - Mọi tài khoản demo có mật khẩu "123456".
// =====================================================================
import oracledb from "oracledb";
import { MongoClient } from "mongodb";
import bcrypt from "bcryptjs";
import { fakerVI as faker } from "@faker-js/faker";
import { config } from "./config.js";
import { CATALOG, REVIEW_COMMENTS, SELLER_REPLIES, SEARCH_KEYWORDS } from "./data/catalog.js";

faker.seed(261);
const S = config.scale;
const N = { sellers: 50 * S, buyers: 500 * S, productsPerShop: 40, orders: 5000 * S, carts: 120 * S, logs: 3000 * S };
const NOW = new Date();
const DAY = 86_400_000;
const DEMO_PASSWORD = "123456";

// ---------- tiện ích random (đều dùng faker để kết quả lặp lại được) ----------
const rnd = () => faker.number.float({ min: 0, max: 1 });
const int = (min, max) => faker.number.int({ min, max });
const pick = (arr) => faker.helpers.arrayElement(arr);
const weighted = (pairs) => faker.helpers.weightedArrayElement(pairs.map(([value, weight]) => ({ value, weight })));
const skewedIndex = (len, power = 1.5) => Math.min(len - 1, Math.floor(len * rnd() ** power)); // ưu tiên phần tử đầu
const round1000 = (x) => Math.max(1000, Math.round(x / 1000) * 1000);
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const minDate = (a, b) => (a < b ? a : b);
const maxDate = (...ds) => new Date(Math.max(...ds.map((d) => d.getTime())));
const phone = () => "0" + pick(["3", "5", "7", "8", "9"]) + faker.string.numeric(8);

const STREETS = ["Lý Thường Kiệt", "Tô Hiến Thành", "Nguyễn Văn Cừ", "Lê Lợi", "Trần Hưng Đạo", "Võ Văn Ngân", "Điện Biên Phủ", "Cách Mạng Tháng 8"];
const DISTRICTS = ["Quận 1", "Quận 3", "Quận 10", "Bình Thạnh", "Thủ Đức", "Gò Vấp", "Ba Đình", "Cầu Giấy", "Hải Châu"];
const CITIES = ["TP. Hồ Chí Minh", "TP. Hồ Chí Minh", "TP. Hồ Chí Minh", "Hà Nội", "Hà Nội", "Đà Nẵng", "Cần Thơ"];
const address = () => `${int(1, 499)} ${pick(STREETS)}, ${pick(DISTRICTS)}, ${pick(CITIES)}`;

// ---------- Oracle: insert hàng loạt bằng executeMany, có thể lấy lại ID qua RETURNING ----------
async function insertRows(conn, table, rows, returningCol) {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const bindDefs = {};
  for (const c of cols) {
    const sample = rows.find((r) => r[c] !== null && r[c] !== undefined)?.[c];
    if (sample instanceof Date) bindDefs[c] = { type: oracledb.DB_TYPE_TIMESTAMP };
    else if (typeof sample === "string")
      bindDefs[c] = { type: oracledb.STRING, maxSize: Math.max(1, ...rows.map((r) => (r[c] ? Buffer.byteLength(r[c]) : 1))) };
    else bindDefs[c] = { type: oracledb.NUMBER };
  }
  let sql = `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => ":" + c).join(", ")})`;
  if (returningCol) {
    sql += ` RETURNING ${returningCol} INTO :out_id`;
    bindDefs.out_id = { type: oracledb.NUMBER, dir: oracledb.BIND_OUT };
  }
  const ids = [];
  for (let i = 0; i < rows.length; i += 5000) {
    const chunk = rows.slice(i, i + 5000).map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
    const res = await conn.executeMany(sql, chunk, { bindDefs });
    if (returningCol) for (const o of res.outBinds) ids.push(o.out_id[0]);
  }
  console.log(`  ${table.padEnd(22)} ${rows.length.toLocaleString("vi-VN")} dòng`);
  return ids;
}

// Bảng con trước, bảng cha sau. Cột thứ 2 = cột IDENTITY cần reset.
const ORACLE_TABLES = [
  ["checkout_requests"],
  ["payments", "payment_id"], ["flash_sale_purchases"], ["order_items"], ["orders", "order_id"],
  ["flash_sales", "flash_sale_id"], ["vouchers", "voucher_id"], ["products", "product_id"],
  ["categories", "category_id"], ["shops", "shop_id"], ["users", "user_id"],
];

async function resetOracle(conn) {
  for (const [t] of ORACLE_TABLES) await conn.execute(`DELETE FROM ${t}`);
  // ALTER là DDL => Oracle tự COMMIT các lệnh DELETE ở trên
  for (const [t, id] of ORACLE_TABLES)
    if (id) await conn.execute(`ALTER TABLE ${t} MODIFY ${id} GENERATED ALWAYS AS IDENTITY (START WITH 1)`);
}

// =====================================================================
// 1. Sinh dữ liệu trong bộ nhớ
// =====================================================================
function buildUsers() {
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const users = [{ email: "admin@bkmart.vn", password_hash: hash, full_name: "Quản trị viên BKMart", phone: phone(), role: "ADMIN", status: "ACTIVE", created_at: addDays(NOW, -420) }];
  for (let i = 1; i <= N.sellers; i++)
    users.push({ email: `seller${i}@bkmart.vn`, password_hash: hash, full_name: faker.person.fullName(), phone: phone(), role: "SELLER", status: "ACTIVE", created_at: addDays(NOW, -int(380, 410)) });
  for (let i = 1; i <= N.buyers; i++)
    users.push({ email: `buyer${i}@bkmart.vn`, password_hash: hash, full_name: faker.person.fullName(), phone: phone(), role: "BUYER",
      status: i > 1 && rnd() < 0.02 ? "LOCKED" : "ACTIVE", created_at: addDays(NOW, -int(5, 400)) });
  return users;
}

function buildShops(sellers) {
  const PREFIX = ["Shop", "Tiệm", "Nhà", "Kho", "Góc"];
  const SUFFIX = ["", " Store", " Official", " Mart", " House", " Việt"];
  const used = new Set();
  return sellers.map((seller, i) => {
    const specialties = faker.helpers.arrayElements(CATALOG.map((_, k) => k), int(1, 2));
    let name;
    for (let attempt = 0; attempt < 5 && (!name || used.has(name)); attempt++)
      name = `${pick(PREFIX)} ${faker.person.firstName()}${pick(SUFFIX)}`;
    if (used.has(name)) name = `${name} ${i + 1}`;
    used.add(name);
    return {
      row: {
        owner_id: seller.id, name,
        description: `Chuyên ${specialties.map((k) => CATALOG[k].name.toLowerCase()).join(" và ")}. Hàng chính hãng, giao nhanh toàn quốc.`,
        address: address(), status: i >= sellers.length - 2 ? "LOCKED" : "ACTIVE", created_at: addDays(seller.created_at, int(0, 10)),
      },
      specialties,
    };
  });
}

const BOOK_SLUGS = new Set(["sach-ky-nang", "giao-trinh"]);

function buildProducts(shops, leavesByParent) {
  const products = [];
  shops.forEach((shop, shopIdx) => {
    const leaves = shop.specialties.flatMap((k) => leavesByParent[k]);
    for (let j = 0; j < N.productsPerShop; j++) {
      const leaf = pick(leaves);
      const brand = pick(leaf.brands), noun = pick(leaf.nouns), adj = pick(leaf.adjectives);
      let name = BOOK_SLUGS.has(leaf.slug) ? `${noun} ${adj} - ${brand}` : `${noun} ${brand} ${adj}`;
      if (!BOOK_SLUGS.has(leaf.slug) && rnd() < 0.35) name += " " + pick(["2025", "2026", "Pro", "Plus", "Lite", "Max"]);
      const [lo, hi] = leaf.price;
      const created = addDays(shop.row.created_at, int(0, 30));
      products.push({
        shopIdx, leaf, brand, adj,
        row: {
          shop_id: null, category_id: leaf.id, name,
          price: round1000(lo + (hi - lo) * rnd() ** 2),
          stock: rnd() < 0.05 ? 0 : int(5, 500),
          sold_count: 0, rating_avg: 0, rating_count: 0,
          thumbnail_url: `https://picsum.photos/seed/bkmart-${products.length + 1}/400/400`,
          status: weighted([["ACTIVE", 90], ["HIDDEN", 8], ["BANNED", 2]]),
          created_at: created, updated_at: created,
        },
      });
    }
  });
  return products;
}

function buildVouchers() {
  const v = (code, shopIdx, type, value, min, max, start, days) => ({
    shopIdx, used: 0,
    row: { code, shop_id: null, discount_type: type, discount_value: value, min_order_value: min, max_discount: max, quantity: 0, used_count: 0, start_at: start, end_at: addDays(start, days) },
  });
  const list = [
    v("BKMART10", null, "PERCENT", 10, 150000, 50000, addDays(NOW, -365), 400),
    v("FREESHIP15K", null, "FIXED", 15000, 0, null, addDays(NOW, -365), 400),
    v("SALE1111", null, "PERCENT", 20, 300000, 100000, addDays(NOW, -343), 5),
    v("SALE1212", null, "PERCENT", 15, 200000, 80000, addDays(NOW, -313), 5),
    v("TET2026", null, "FIXED", 50000, 400000, null, addDays(NOW, -265), 20),
    v("HE2026", null, "PERCENT", 12, 250000, 60000, addDays(NOW, -140), 60),
    v("BKMART1010", null, "FIXED", 30000, 199000, null, addDays(NOW, -12), 30),
  ];
  for (let s = 0; s < N.sellers; s += 5)
    list.push(v(`SHOP${s + 1}GIAM${pick([5, 8, 10])}`, s, "PERCENT", pick([5, 8, 10]), 100000, 40000, addDays(NOW, -200), 260));
  for (const x of list) if (x.shopIdx !== null) x.row.discount_value = Number(x.row.code.match(/GIAM(\d+)/)[1]);
  return list;
}

function statusByAge(daysAgo) {
  if (daysAgo > 7) return weighted([["DELIVERED", 88], ["CANCELLED", 12]]);
  if (daysAgo > 3) return weighted([["SHIPPING", 50], ["DELIVERED", 40], ["CANCELLED", 10]]);
  return weighted([["PENDING", 40], ["CONFIRMED", 35], ["SHIPPING", 15], ["CANCELLED", 10]]);
}

function buildOrders(users, shops, products, vouchers) {
  const buyers = users.filter((u) => u.role === "BUYER");
  const activeBuyers = buyers.slice(0, Math.floor(buyers.length * 0.9)); // ~10% khách chưa từng mua (cho câu subquery)
  const productsByShop = shops.map(() => []);
  products.forEach((p, idx) => p.row.status !== "BANNED" && productsByShop[p.shopIdx].push(idx));

  const orders = [];
  for (let k = 0; k < N.orders; k++) {
    const buyer = activeBuyers[skewedIndex(activeBuyers.length)];
    const shopIdx = skewedIndex(shops.length, 1.3);
    const chosen = faker.helpers.arrayElements(productsByShop[shopIdx], weighted([[1, 60], [2, 28], [3, 12]]));
    let created = new Date(NOW.getTime() - 365 * DAY * rnd() ** 1.4);
    created = maxDate(created, addDays(buyer.created_at, 1), addDays(shops[shopIdx].row.created_at, 1),
      ...chosen.map((i) => addDays(products[i].row.created_at, 1)));
    if (created > NOW) created = new Date(NOW.getTime() - int(1, 120) * 60_000);
    const daysAgo = (NOW - created) / DAY;

    const items = chosen.map((idx) => ({ idx, quantity: weighted([[1, 75], [2, 18], [3, 7]]), unit_price: products[idx].row.price }));
    const subtotal = items.reduce((s, it) => s + it.quantity * it.unit_price, 0);
    const shipping_fee = subtotal >= 300000 ? 0 : pick([15000, 22000, 30000]);

    let voucherIdx = null, discount = 0;
    if (rnd() < 0.25) {
      const ok = vouchers.map((v, i) => i).filter((i) => {
        const v = vouchers[i];
        return v.row.start_at <= created && created <= v.row.end_at && subtotal >= v.row.min_order_value && (v.shopIdx === null || v.shopIdx === shopIdx);
      });
      if (ok.length) {
        voucherIdx = pick(ok);
        const v = vouchers[voucherIdx].row;
        discount = v.discount_type === "PERCENT" ? Math.round((subtotal * v.discount_value) / 100 / 1000) * 1000 : v.discount_value;
        if (v.max_discount) discount = Math.min(discount, v.max_discount);
        discount = Math.min(discount, subtotal);
        vouchers[voucherIdx].used++;
      }
    }

    const status = statusByAge(daysAgo);
    const lag = { PENDING: 0, CONFIRMED: 0.5, SHIPPING: 2, DELIVERED: int(3, 7), CANCELLED: 0.3 }[status];
    const updated = minDate(addDays(created, lag), NOW);
    const method = weighted([["COD", 50], ["BANK", 25], ["EWALLET", 25]]);
    const online = method !== "COD";
    const total = subtotal - discount + shipping_fee;
    let payStatus, paidAt = null;
    if (status === "DELIVERED") { payStatus = "PAID"; paidAt = online ? created : updated; }
    else if (status === "CANCELLED") payStatus = online ? "REFUNDED" : "FAILED";
    else if (online) { payStatus = "PAID"; paidAt = created; }
    else payStatus = "PENDING";
    if (payStatus === "REFUNDED") paidAt = created;

    orders.push({
      buyer, shopIdx, voucherIdx, items,
      row: {
        buyer_id: buyer.id, shop_id: null, voucher_id: null, status, subtotal, discount, shipping_fee, total,
        receiver_name: buyer.full_name, receiver_phone: buyer.phone, shipping_address: address(),
        note: rnd() < 0.1 ? pick(["Giao giờ hành chính", "Gọi trước khi giao", "Đóng gói kỹ giúp mình", "Để ở bảo vệ"]) : null,
        created_at: created, updated_at: updated,
      },
      payment: { order_id: null, method, amount: total, status: payStatus, paid_at: paidAt },
    });
    if (status !== "CANCELLED") for (const it of items) products[it.idx].row.sold_count += it.quantity;
  }
  return orders;
}

function buildReviews(orders, products) {
  const reviews = [];
  for (const o of orders) {
    if (o.row.status !== "DELIVERED") continue;
    for (const it of o.items) {
      if (rnd() > 0.55) continue;
      const rating = weighted([[5, 55], [4, 28], [3, 10], [2, 4], [1, 3]]);
      const createdAt = minDate(addDays(o.row.updated_at, int(0, 5)), NOW);
      const r = { idx: it.idx, order: o, doc: { rating, comment: pick(REVIEW_COMMENTS[rating]), userId: o.buyer.id, userName: o.buyer.full_name, images: [], createdAt } };
      if (rnd() < 0.3) r.doc.sellerReply = { content: pick(SELLER_REPLIES), repliedAt: minDate(addDays(createdAt, 1), NOW) };
      reviews.push(r);
      const p = products[it.idx].row;
      p.rating_avg = (p.rating_avg * p.rating_count + rating) / (p.rating_count + 1);
      p.rating_count++;
    }
  }
  for (const p of products) p.row.rating_avg = Math.round(p.row.rating_avg * 10) / 10;
  return reviews;
}

function buildVariants(productId, options) {
  if (!options) return [];
  let combos = [{}];
  for (const [key, values] of Object.entries(options)) {
    const chosen = faker.helpers.arrayElements(values, int(2, Math.min(4, values.length)));
    combos = combos.flatMap((c) => chosen.map((v) => ({ ...c, [key]: v })));
  }
  return combos.slice(0, 12).map((opt) => ({
    sku: `${productId}-` + Object.values(opt).join("-").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/[^a-z0-9-]+/gi, "").toUpperCase(),
    options: opt,
    priceDelta: rnd() < 0.3 ? int(1, 5) * 10000 : 0,
  }));
}

// =====================================================================
// 2. Ghi vào Oracle + MongoDB
// =====================================================================
async function main() {
  console.log(`Seed BKMart (scale=${S}) ...`);
  const conn = await oracledb.getConnection(config.oracle);
  const mongo = await new MongoClient(config.mongo.uri).connect();
  const mdb = mongo.db(config.mongo.db);
  try {
    console.log("[oracle] xóa dữ liệu cũ + reset IDENTITY");
    await resetOracle(conn);

    console.log("[oracle] ghi dữ liệu (1 transaction)");
    // --- users ---
    const users = buildUsers();
    (await insertRows(conn, "users", users, "user_id")).forEach((id, i) => (users[i].id = id));

    // --- categories: cha trước, con sau ---
    const parentIds = await insertRows(conn, "categories", CATALOG.map((p) => ({ parent_id: null, name: p.name, slug: p.slug })), "category_id");
    const leafDefs = CATALOG.flatMap((p, k) => p.children.map((c) => ({ ...c, parentIdx: k })));
    const leafIds = await insertRows(conn, "categories", leafDefs.map((c) => ({ parent_id: parentIds[c.parentIdx], name: c.name, slug: c.slug })), "category_id");
    leafDefs.forEach((c, i) => (c.id = leafIds[i]));
    const leavesByParent = CATALOG.map((_, k) => leafDefs.filter((c) => c.parentIdx === k));

    // --- shops ---
    const shops = buildShops(users.filter((u) => u.role === "SELLER"));
    (await insertRows(conn, "shops", shops.map((s) => s.row), "shop_id")).forEach((id, i) => (shops[i].id = id));

    // --- mô phỏng trước đơn hàng + đánh giá để tính sẵn sold_count, rating_avg cho products ---
    const products = buildProducts(shops, leavesByParent);
    const vouchers = buildVouchers();
    const orders = buildOrders(users, shops, products, vouchers);
    const reviews = buildReviews(orders, products);

    for (const p of products) p.row.shop_id = shops[p.shopIdx].id;
    (await insertRows(conn, "products", products.map((p) => p.row), "product_id")).forEach((id, i) => (products[i].id = id));

    for (const v of vouchers) {
      v.row.shop_id = v.shopIdx === null ? null : shops[v.shopIdx].id;
      v.row.used_count = v.used;
      v.row.quantity = Math.max(v.used + int(20, 200), 100);
    }
    (await insertRows(conn, "vouchers", vouchers.map((v) => v.row), "voucher_id")).forEach((id, i) => (vouchers[i].id = id));

    for (const o of orders) {
      o.row.shop_id = shops[o.shopIdx].id;
      o.row.voucher_id = o.voucherIdx === null ? null : vouchers[o.voucherIdx].id;
    }
    (await insertRows(conn, "orders", orders.map((o) => o.row), "order_id")).forEach((id, i) => (orders[i].id = id));

    await insertRows(conn, "order_items", orders.flatMap((o) => o.items.map((it) => ({
      order_id: o.id, product_id: products[it.idx].id, quantity: it.quantity, unit_price: it.unit_price,
      product_name: products[it.idx].row.name, flash_sale_id: null,
    }))));
    await insertRows(conn, "payments", orders.map((o) => ({ ...o.payment, order_id: o.id })));

    // --- flash sale: 2 đã kết thúc, 2 đang diễn ra, 2 sắp tới ---
    const fsCandidates = products.filter((p) => p.row.status === "ACTIVE" && p.row.stock >= 30 && shops[p.shopIdx].row.status === "ACTIVE");
    const windows = [[-30, -29], [-10, -9], [-0.1, 1], [-0.1, 1], [1, 2], [3, 4]];
    await insertRows(conn, "flash_sales", faker.helpers.arrayElements(fsCandidates, windows.length).map((p, i) => ({
      product_id: p.id, sale_price: round1000(p.row.price * 0.6), quantity: pick([10, 20, 50]), sold: 0,
      start_at: addDays(NOW, windows[i][0]), end_at: addDays(NOW, windows[i][1]),
    })));

    await conn.commit();
    console.log("[oracle] COMMIT xong, thu thập thống kê cho optimizer ...");
    await conn.execute(`BEGIN DBMS_STATS.GATHER_SCHEMA_STATS(USER); END;`);

    // ---------------- MongoDB ----------------
    console.log("[mongo] xóa dữ liệu cũ");
    for (const c of ["product_details", "reviews", "carts", "activity_logs"]) await mdb.collection(c).deleteMany({});

    console.log("[mongo] ghi dữ liệu");
    const details = products.map((p) => {
      const attributes = { brand: p.brand, ...p.leaf.attrs(faker) };
      const lines = Object.entries(attributes).map(([k, v]) => `- ${k}: ${v}`).join("\n");
      return {
        productId: p.id, shopId: shops[p.shopIdx].id,
        description: `${p.row.name}\n\n${lines}\n\nCam kết hàng chính hãng. Đổi trả trong 7 ngày nếu lỗi do nhà sản xuất.`,
        attributes,
        images: [1, 2, 3].map((n) => `https://picsum.photos/seed/bkmart-${p.id}-${n}/800/800`),
        variants: buildVariants(p.id, p.leaf.options),
        tags: [p.leaf.name.toLowerCase(), p.brand.toLowerCase(), p.adj.toLowerCase()],
        updatedAt: p.row.created_at,
      };
    });
    await mdb.collection("product_details").insertMany(details);
    await mdb.collection("reviews").insertMany(reviews.map((r) => ({ productId: products[r.idx].id, orderId: r.order.id, ...r.doc })));

    const buyers = users.filter((u) => u.role === "BUYER" && u.status === "ACTIVE");
    const sellable = products.filter((p) => p.row.status === "ACTIVE" && p.row.stock > 0 && shops[p.shopIdx].row.status === "ACTIVE");
    await mdb.collection("carts").insertMany(faker.helpers.arrayElements(buyers, N.carts).map((u) => ({
      userId: u.id,
      items: faker.helpers.arrayElements(sellable, int(1, 5)).map((p) => ({
        productId: p.id, shopId: shops[p.shopIdx].id, quantity: int(1, 3), selected: true, addedAt: addDays(NOW, -int(0, 14)),
      })),
      updatedAt: NOW,
    })));

    await mdb.collection("activity_logs").insertMany(Array.from({ length: N.logs }, () => {
      const action = weighted([["VIEW_PRODUCT", 60], ["SEARCH", 30], ["ADD_TO_CART", 10]]);
      const meta = action === "SEARCH" ? { keyword: pick(SEARCH_KEYWORDS) } : { productId: pick(products).id };
      return { userId: pick(buyers).id, action, meta, at: new Date(NOW.getTime() - 30 * DAY * rnd()) };
    }));

    // ---------------- Tóm tắt ----------------
    console.log("\n=== Kết quả ===");
    const tables = ["users", "shops", "categories", "products", "vouchers", "orders", "order_items", "payments", "flash_sales"];
    for (const t of tables) {
      const r = await conn.execute(`SELECT COUNT(*) FROM ${t}`);
      console.log(`  oracle.${t.padEnd(16)} ${r.rows[0][0]}`);
    }
    for (const c of ["product_details", "reviews", "carts", "activity_logs"])
      console.log(`  mongo.${c.padEnd(17)} ${await mdb.collection(c).countDocuments()}`);
    console.log(`\nTài khoản demo (mật khẩu ${DEMO_PASSWORD}): admin@bkmart.vn · seller1@bkmart.vn · buyer1@bkmart.vn`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.close();
    await mongo.close();
  }
}

main().catch((err) => {
  console.error("\nSEED THẤT BẠI:", err);
  process.exit(1);
});
