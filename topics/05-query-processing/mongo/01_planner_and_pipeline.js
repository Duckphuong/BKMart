// =====================================================================
// Topic 05 · Query Processing · MongoDB — Thí nghiệm 1:
//   1) Query Planner (Multi-Plan Trial: Winning Plan vs Rejected Plans) & Plan Cache
//   2) Tối ưu Aggregation Pipeline: đẩy $match lên đầu (Predicate Pushdown) & gộp $sort + $limit (Top-K Sort)
// Chạy:
//   docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/topics/05-query-processing/mongo/01_planner_and_pipeline.js
// =====================================================================
const N = 50000;

function bench(label, fn, runs = 5) {
  let n = fn();
  let total = 0;
  for (let i = 0; i < runs; i++) {
    const t = Date.now();
    n = fn();
    total += Date.now() - t;
  }
  print(`${label.padEnd(56)} rows=${String(n).padStart(7)}   avg=${(total / runs).toFixed(2).padStart(9)} ms`);
}

db.exp_qp_stats.drop();
db.createCollection("exp_qp_stats");

print(`==== 1.1 Nạp ${N.toLocaleString("vi-VN")} đơn hàng vào exp_qp_stats ====`);
let batch = [];
for (let i = 1; i <= N; i++) {
  const status = i % 100 === 0 ? "PENDING" : i % 25 === 1 ? "CANCELLED" : "DELIVERED";
  batch.push({
    _id: i,
    buyerId: 1 + (i % 2000),
    shopId: 1 + (i % 500),
    status,
    total: 100000 + ((i * 7919) % 5000) * 1000,
    discount: (i % 10) * 5000,
  });
  if (batch.length === 10000) {
    db.exp_qp_stats.insertMany(batch, { ordered: false });
    batch = [];
  }
}

// Tạo 3 index ứng viên để xem Query Planner chạy đua (Empirical Multi-Plan Trial)
db.exp_qp_stats.createIndex({ status: 1 }, { name: "ix_status_only" });
db.exp_qp_stats.createIndex({ shopId: 1 }, { name: "ix_shop_only" });
db.exp_qp_stats.createIndex({ shopId: 1, status: 1, total: -1 }, { name: "ix_shop_status_total" });

print("\n==== 1.2 Query Planner: Đua nhiều Plan ứng viên (allPlansExecution) & lưu Plan Cache ====");
const exp = db.exp_qp_stats
  .find({ shopId: 10, status: "DELIVERED" })
  .sort({ total: -1 })
  .explain("allPlansExecution");

const winning = exp.queryPlanner.winningPlan;
const rejectedCount = exp.queryPlanner.rejectedPlans.length;
print(`  Winning Plan:  ${JSON.stringify(winning)}`);
print(`  Số Rejected Plans bị loại sau khi chạy thử: ${rejectedCount}`);
const allPlans = exp.executionStats.allPlansExecution || [];
for (let i = 0; i < allPlans.length; i++) {
  const p = allPlans[i];
  print(
    `    Ứng viên #${i + 1}: score=${(p.score || 0).toFixed(4)} | keysExamined=${p.totalKeysExamined} | docsExamined=${p.totalDocsExamined} | stage=${p.executionStages.stage}`
  );
}

// Thực thi thật để MongoDB ghi plan thắng cuộc vào Plan Cache
db.exp_qp_stats.find({ shopId: 10, status: "DELIVERED" }).sort({ total: -1 }).toArray();
const cacheEntries = db.exp_qp_stats.getPlanCache().list();
print(`  Số mục trong Plan Cache của exp_qp_stats: ${cacheEntries.length}`);
if (cacheEntries.length > 0) {
  print(`    Cache entry[0]: works=${cacheEntries[0].works} | isActive=${cacheEntries[0].isActive}`);
}

print("\n==== 1.3 Tối ưu Aggregation Pipeline: thứ tự đặt $match và gộp $sort + $limit ====");
// Pipeline chưa tối ưu: tính toán $project / $addFields trước rồi mới lọc trên trường tính toán -> phải quét toàn bộ 50.000 docs
bench("Pipeline A [Chưa tối ưu: tính toán trước, lọc sau]", () =>
  db.exp_qp_stats
    .aggregate([
      { $project: { shopAndStatus: { $concat: [{ $toString: "$shopId" }, "-", "$status"] }, netTotal: { $subtract: ["$total", "$discount"] } } },
      { $match: { shopAndStatus: "10-DELIVERED" } },
      { $sort: { netTotal: -1 } },
    ])
    .toArray().length
);

// Pipeline đã tối ưu: đẩy $match trên trường gốc lên đầu để tận dụng index ix_shop_status_total
bench("Pipeline B [Đã tối ưu: đẩy $match lên đầu -> IXSCAN]", () =>
  db.exp_qp_stats
    .aggregate([
      { $match: { shopId: 10, status: "DELIVERED" } },
      { $project: { netTotal: { $subtract: ["$total", "$discount"] } } },
      { $sort: { netTotal: -1 } },
    ])
    .toArray().length
);

// So sánh $sort toàn bộ 50.000 docs rồi cắt mảng vs $sort kèm $limit 10 (Top-K coalescing)
bench("Pipeline C [$sort 50.000 docs không có $limit]", () =>
  db.exp_qp_stats.aggregate([{ $sort: { total: -1 } }]).toArray().slice(0, 10).length
);

bench("Pipeline D [$sort + $limit 10 (Top-K heap sort)]", () =>
  db.exp_qp_stats.aggregate([{ $sort: { total: -1 } }, { $limit: 10 }]).toArray().length
);
