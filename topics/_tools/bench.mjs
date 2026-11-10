// =====================================================================
// Công cụ benchmark dùng chung cho cả nhóm (TV2, TV3, TV4).
//
// 1. Dùng làm thư viện trong script Node của các topic:
//    import { runBench, writeCsv } from "../_tools/bench.mjs";
//    const r = await runBench("Checkout có transaction", async () => { ... }, { runs: 10, warmup: 1 });
//    writeCsv("03-transaction", "checkout-bench.csv", [r]);
//
// 2. Chạy trực tiếp từ CLI để xuất CSV tổng hợp cho topic 02-indexing:
//    node topics/_tools/bench.mjs
//    node topics/_tools/bench.mjs --runs=10 --scale=50000
// =====================================================================
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const topicsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0;
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1));
  return sortedValues[idx];
}

/**
 * Chạy hàm fn (sync hoặc async):
 *  - Bỏ qua `warmup` lần chạy đầu tiên (làm nóng cache / connection pool)
 *  - Đo `runs` lần tiếp theo bằng performance.now()
 *  - Trả về { label, runs, rows, avgMs, p50Ms, p95Ms, minMs, maxMs, samples }
 */
export async function runBench(label, fn, { runs = 5, warmup = 1, meta = {} } = {}) {
  let rows = 0;
  for (let w = 0; w < warmup; w++) {
    const out = await fn();
    if (typeof out === "number") rows = out;
    else if (Array.isArray(out)) rows = out.length;
  }

  const samples = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const out = await fn();
    const dt = performance.now() - t0;
    samples.push(dt);
    if (typeof out === "number") rows = out;
    else if (Array.isArray(out)) rows = out.length;
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((a, b) => a + b, 0);
  const round2 = (x) => Math.round(x * 100) / 100;

  const result = {
    label,
    ...meta,
    runs,
    rows,
    avgMs: round2(sum / runs),
    p50Ms: round2(percentile(sorted, 50)),
    p95Ms: round2(percentile(sorted, 95)),
    minMs: round2(sorted[0] ?? 0),
    maxMs: round2(sorted[sorted.length - 1] ?? 0),
  };

  console.log(
    `${label.padEnd(52)} rows=${String(rows).padStart(7)} | avg=${String(result.avgMs.toFixed(2)).padStart(8)} ms | p95=${String(result.p95Ms.toFixed(2)).padStart(8)} ms | min=${String(result.minMs.toFixed(2)).padStart(7)} ms`
  );
  return result;
}

/**
 * Ghi mảng kết quả ra file CSV trong topics/<topic>/results/<filename>
 */
export function writeCsv(topicDir, filename, records) {
  if (!records.length) return null;
  const resultsDir = path.join(topicsRoot, topicDir, "results");
  fs.mkdirSync(resultsDir, { recursive: true });
  const filePath = path.join(resultsDir, filename);
  const headers = Object.keys(records[0]);
  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.join(","),
    ...records.map((r) => headers.map((h) => escapeCsv(r[h])).join(",")),
  ];
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
  console.log(`>> Đã lưu CSV: topics/${topicDir}/results/${filename}`);
  return filePath;
}

// Nếu gọi trực tiếp từ dòng lệnh: chạy bộ đo chuẩn cho Topic 02 và xuất CSV
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { default: oracledb } = await import("oracledb");
  const { MongoClient } = await import("mongodb");
  const { config } = await import("../../database/seed/config.js");

  const argVal = (name, def) => {
    const found = process.argv.find((a) => a.startsWith(`--${name}=`));
    return found ? Number(found.split("=")[1]) : def;
  };
  const runs = argVal("runs", 5);

  console.log(`Chạy benchmark Topic 02 (warmup=1, runs=${runs}) trên dữ liệu BKMart...\n`);
  const conn = await oracledb.getConnection(config.oracle);
  const mclient = new MongoClient(config.mongo.uri);
  await mclient.connect();
  const mdb = mclient.db(config.mongo.db);

  const records = [];
  try {
    records.push(
      await runBench(
        "[Oracle] Q1: UPPER(name) LIKE 'LAPTOP%' (Function-Based)",
        async () => {
          const r = await conn.execute(
            `SELECT product_id, name, price FROM products WHERE UPPER(name) LIKE 'LAPTOP%'`
          );
          return r.rows.length;
        },
        { runs, meta: { dbms: "Oracle", query: "Q1_upper_name", index: "IX_PRODUCTS_UPPER_NAME" } }
      )
    );

    records.push(
      await runBench(
        "[Oracle] Q2: Lọc category+status+price + sort sold DESC (ESR)",
        async () => {
          const r = await conn.execute(
            `SELECT product_id, name, price, sold_count FROM products
             WHERE category_id = 9 AND status = 'ACTIVE' AND price BETWEEN 100000 AND 30000000
             ORDER BY sold_count DESC FETCH FIRST 20 ROWS ONLY`
          );
          return r.rows.length;
        },
        { runs, meta: { dbms: "Oracle", query: "Q2_esr_filter_sort", index: "IX_PRODUCTS_CAT_STATUS_SOLD" } }
      )
    );

    records.push(
      await runBench(
        "[Oracle] Q3: Covering Scan (category_id, status, sold_count, price)",
        async () => {
          const r = await conn.execute(
            `SELECT category_id, sold_count, price FROM products
             WHERE category_id = 9 AND status = 'ACTIVE' AND price BETWEEN 100000 AND 30000000`
          );
          return r.rows.length;
        },
        { runs, meta: { dbms: "Oracle", query: "Q3_covering_scan", index: "IX_PRODUCTS_CAT_STATUS_SOLD" } }
      )
    );

    records.push(
      await runBench(
        "[Mongo]  Q4: Text Index $text search 'cotton' trên product_details",
        async () => {
          const docs = await mdb
            .collection("product_details")
            .find({ $text: { $search: "cotton" } }, { projection: { _id: 0, productId: 1 } })
            .toArray();
          return docs.length;
        },
        { runs, meta: { dbms: "MongoDB", query: "Q4_text_search", index: "ix_details_text" } }
      )
    );

    records.push(
      await runBench(
        "[Mongo]  Q5: Compound ESR Index danh sách review theo sao + ngày",
        async () => {
          const docs = await mdb
            .collection("reviews")
            .find({ productId: 1, rating: 5 }, { projection: { _id: 0 } })
            .sort({ createdAt: -1 })
            .limit(20)
            .toArray();
          return docs.length;
        },
        { runs, meta: { dbms: "MongoDB", query: "Q5_reviews_esr", index: "ix_reviews_prod_rating_date" } }
      )
    );

    writeCsv("02-indexing", "bench-summary.csv", records);
  } finally {
    await conn.close();
    await mclient.close();
  }
}
