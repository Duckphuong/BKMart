// =====================================================================
// TV2 — Sinh dữ liệu lớn (500k–1M sản phẩm, 1–2M đơn hàng) phục vụ benchmark.
// Ghi theo lô (executeMany cho Oracle, insertMany với ordered:false cho MongoDB)
// vào bảng/collection riêng (EXP_BIG_PRODUCTS, EXP_BIG_ORDERS / exp_big_products, exp_big_orders)
// để KHÔNG ghi đè dữ liệu mẫu của ứng dụng BKMart.
//
// Phân phối dữ liệu giống thực tế (skewed):
//   - Vài danh mục đầu (Thời trang, Điện thoại, Phụ kiện) chiếm phần lớn sản phẩm & đơn hàng
//   - Giá sản phẩm phân phối lệch phải (nhiều hàng phổ thông 50k–500k, ít hàng cao cấp 10M–40M)
//
// Cách chạy:
//   npm run db:big                                        # mặc định: 500.000 sản phẩm + 1.000.000 đơn hàng
//   node database/seed/big.js --products=100000 --orders=200000   # chạy nhanh với số lượng tùy chỉnh
//   node database/seed/big.js --clean                     # xóa bảng/collection EXP_BIG_* để giải phóng đĩa
// =====================================================================
import oracledb from "oracledb";
import { MongoClient } from "mongodb";
import { config } from "./config.js";

function parseArg(name, defaultValue) {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg ? Number(arg.split("=")[1]) : defaultValue;
}

const isClean = process.argv.includes("--clean");
const PRODUCTS_COUNT = parseArg("products", 500_000);
const ORDERS_COUNT = parseArg("orders", 1_000_000);
const BATCH_SIZE = parseArg("batch", 10_000);

// PRNG tất định (Mulberry32) cực nhanh để sinh hàng triệu dòng không bị nghẽn CPU bởi Faker
function createPrng(seed = 26102) {
  let a = seed >>> 0;
  return function nextFloat() {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = createPrng(26102);
// Phân phối lệch (Zipf-like): ưu tiên các chỉ số đầu (danh mục đông, shop lớn)
const skewedInt = (min, max, power = 2.2) => min + Math.floor((max - min + 1) * Math.pow(rand(), power));
// Giá phân phối lệch phải: đa số 50k..600k, một phần nhỏ lên tới 35 triệu
const skewedPrice = () => Math.max(20_000, Math.round((50_000 + Math.pow(rand(), 3.2) * 35_000_000) / 1000) * 1000);

const PRODUCT_NAMES = [
  "Áo thun cotton form rộng",
  "Tai nghe Bluetooth chống ồn",
  "Điện thoại thông minh 5G",
  "Laptop mỏng nhẹ văn phòng",
  "Bàn phím cơ không dây RGB",
  "Chuột gaming siêu nhẹ",
  "Giày chạy bộ thể thao",
  "Balo chống nước đa năng",
  "Sạc nhanh GaN 65W",
  "Kem chống nắng phổ rộng",
];

const BRANDS = ["Coolmate", "Samsung", "Asus", "Sony", "Logitech", "Akko", "Nike", "Anker", "Xiaomi", "Apple"];
const ORDER_STATUSES = ["DELIVERED", "DELIVERED", "DELIVERED", "SHIPPING", "CONFIRMED", "PENDING", "CANCELLED"];

async function dropBigTables(conn, mdb) {
  for (const t of ["EXP_BIG_ORDERS", "EXP_BIG_PRODUCTS"]) {
    await conn.execute(`BEGIN EXECUTE IMMEDIATE 'DROP TABLE ${t} PURGE'; EXCEPTION WHEN OTHERS THEN NULL; END;`);
  }
  await mdb.collection("exp_big_products").drop().catch(() => {});
  await mdb.collection("exp_big_orders").drop().catch(() => {});
}

async function main() {
  const conn = await oracledb.getConnection(config.oracle);
  const mclient = new MongoClient(config.mongo.uri);
  await mclient.connect();
  const mdb = mclient.db(config.mongo.db);

  try {
    if (isClean) {
      console.log("Đang xóa bảng/collection EXP_BIG_* ...");
      await dropBigTables(conn, mdb);
      console.log("Đã dọn sạch EXP_BIG_PRODUCTS và EXP_BIG_ORDERS trên cả Oracle và MongoDB.");
      return;
    }

    console.log(
      `=== Bắt đầu sinh dữ liệu lớn: ${PRODUCTS_COUNT.toLocaleString("vi-VN")} sản phẩm & ${ORDERS_COUNT.toLocaleString("vi-VN")} đơn hàng (lô ${BATCH_SIZE.toLocaleString("vi-VN")}) ===`
    );
    await dropBigTables(conn, mdb);

    await conn.execute(`
      CREATE TABLE exp_big_products (
        product_id  NUMBER PRIMARY KEY,
        shop_id     NUMBER        NOT NULL,
        category_id NUMBER        NOT NULL,
        name        VARCHAR2(160) NOT NULL,
        price       NUMBER(12,0)  NOT NULL,
        stock       NUMBER(10,0)  NOT NULL,
        sold_count  NUMBER(10,0)  NOT NULL,
        rating_avg  NUMBER(2,1)   NOT NULL,
        status      VARCHAR2(10)  NOT NULL,
        created_at  TIMESTAMP     NOT NULL
      ) NOLOGGING
    `);

    await conn.execute(`
      CREATE TABLE exp_big_orders (
        order_id    NUMBER PRIMARY KEY,
        buyer_id    NUMBER       NOT NULL,
        shop_id     NUMBER       NOT NULL,
        product_id  NUMBER       NOT NULL,
        status      VARCHAR2(12) NOT NULL,
        total       NUMBER(14,0) NOT NULL,
        created_at  TIMESTAMP    NOT NULL
      ) NOLOGGING
    `);

    const baseMs = new Date("2025-01-01T00:00:00Z").getTime();
    const tProd0 = Date.now();

    const prodSql = `INSERT /*+ APPEND_VALUES */ INTO exp_big_products
      (product_id, shop_id, category_id, name, price, stock, sold_count, rating_avg, status, created_at)
      VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, :10)`;
    const prodBindDefs = [
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.STRING, maxSize: 160 },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.STRING, maxSize: 12 },
      { type: oracledb.DB_TYPE_TIMESTAMP },
    ];

    for (let offset = 0; offset < PRODUCTS_COUNT; offset += BATCH_SIZE) {
      const size = Math.min(BATCH_SIZE, PRODUCTS_COUNT - offset);
      const oraRows = new Array(size);
      const mongoDocs = new Array(size);

      for (let k = 0; k < size; k++) {
        const id = offset + k + 1;
        const shopId = skewedInt(1, 500, 1.8);
        const categoryId = skewedInt(1, 27, 2.4); // Danh mục 1..5 rất đông
        const brand = BRANDS[id % BRANDS.length];
        const name = `${PRODUCT_NAMES[id % PRODUCT_NAMES.length]} ${brand} #${id}`;
        const price = skewedPrice();
        const stock = Math.floor(rand() * 200);
        const soldCount = skewedInt(0, 5000, 2.5);
        const ratingAvg = Math.round((3.2 + rand() * 1.8) * 10) / 10;
        const status = rand() < 0.88 ? "ACTIVE" : rand() < 0.96 ? "HIDDEN" : "BANNED";
        const createdAt = new Date(baseMs + Math.floor(rand() * 365 * 86_400_000));

        oraRows[k] = [id, shopId, categoryId, name, price, stock, soldCount, ratingAvg, status, createdAt];
        mongoDocs[k] = {
          _id: id,
          shopId,
          categoryId,
          name,
          price,
          stock,
          soldCount,
          ratingAvg,
          status,
          attributes: { brand, warrantyMonths: id % 2 === 0 ? 12 : 24 },
          tags: [brand.toLowerCase(), `cat-${categoryId}`],
          createdAt,
        };
      }

      await Promise.all([
        conn.executeMany(prodSql, oraRows, { autoCommit: true, bindDefs: prodBindDefs }),
        mdb.collection("exp_big_products").insertMany(mongoDocs, { ordered: false }),
      ]);

      if ((offset + size) % 100_000 === 0 || offset + size === PRODUCTS_COUNT) {
        console.log(`  [products] ${(offset + size).toLocaleString("vi-VN")} / ${PRODUCTS_COUNT.toLocaleString("vi-VN")} (${((Date.now() - tProd0) / 1000).toFixed(1)}s)`);
      }
    }

    const tOrd0 = Date.now();
    const ordSql = `INSERT /*+ APPEND_VALUES */ INTO exp_big_orders
      (order_id, buyer_id, shop_id, product_id, status, total, created_at)
      VALUES (:1, :2, :3, :4, :5, :6, :7)`;
    const ordBindDefs = [
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.NUMBER },
      { type: oracledb.STRING, maxSize: 12 },
      { type: oracledb.NUMBER },
      { type: oracledb.DB_TYPE_TIMESTAMP },
    ];

    for (let offset = 0; offset < ORDERS_COUNT; offset += BATCH_SIZE) {
      const size = Math.min(BATCH_SIZE, ORDERS_COUNT - offset);
      const oraRows = new Array(size);
      const mongoDocs = new Array(size);

      for (let k = 0; k < size; k++) {
        const id = offset + k + 1;
        const buyerId = skewedInt(1, 20_000, 1.7);
        const shopId = skewedInt(1, 500, 1.8);
        const productId = skewedInt(1, PRODUCTS_COUNT, 2.0);
        const status = ORDER_STATUSES[id % ORDER_STATUSES.length];
        const total = skewedPrice();
        const createdAt = new Date(baseMs + Math.floor(rand() * 365 * 86_400_000));

        oraRows[k] = [id, buyerId, shopId, productId, status, total, createdAt];
        mongoDocs[k] = { _id: id, buyerId, shopId, productId, status, total, createdAt };
      }

      await Promise.all([
        conn.executeMany(ordSql, oraRows, { autoCommit: true, bindDefs: ordBindDefs }),
        mdb.collection("exp_big_orders").insertMany(mongoDocs, { ordered: false }),
      ]);

      if ((offset + size) % 200_000 === 0 || offset + size === ORDERS_COUNT) {
        console.log(`  [orders]   ${(offset + size).toLocaleString("vi-VN")} / ${ORDERS_COUNT.toLocaleString("vi-VN")} (${((Date.now() - tOrd0) / 1000).toFixed(1)}s)`);
      }
    }

    console.log("Thu thập thống kê optimizer (DBMS_STATS) cho EXP_BIG_PRODUCTS & EXP_BIG_ORDERS...");
    await conn.execute(`BEGIN
      DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_BIG_PRODUCTS', cascade => TRUE);
      DBMS_STATS.GATHER_TABLE_STATS(USER, 'EXP_BIG_ORDERS', cascade => TRUE);
    END;`);

    console.log("\nHoàn tất! Để xóa dữ liệu lớn sau khi benchmark: node database/seed/big.js --clean");
  } finally {
    await conn.close();
    await mclient.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
