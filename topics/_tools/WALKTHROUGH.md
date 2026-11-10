# Teammate 2 (TV2) — Shared Benchmark & Big Data Tools Walkthrough

This guide explains the two shared utilities you were assigned to build for the team in [docs/phan-cong.html](file:///Users/qcl/personal/projects/BKMart/docs/phan-cong.html) and [docs/viec-tung-thanh-vien.html](file:///Users/qcl/personal/projects/BKMart/docs/viec-tung-thanh-vien.html):
1. **Benchmark Tool**: [topics/_tools/bench.mjs](file:///Users/qcl/personal/projects/BKMart/topics/_tools/bench.mjs) (and compatibility wrapper [topics/_bench/bench.js](file:///Users/qcl/personal/projects/BKMart/topics/_bench/bench.js))
2. **Big Data Generator**: [database/seed/big.js](file:///Users/qcl/personal/projects/BKMart/database/seed/big.js)

---

## 1. Shared Benchmark Tool (`topics/_tools/bench.mjs`)

### What Was Required
- Run any query or function $N$ times, **discard the first run** (cold cache / connection warmup), compute the **average (`avgMs`)** and **95th percentile (`p95Ms`)**, print a formatted summary line, and **save the results to a CSV file** in `topics/<topic>/results/*.csv`.
- Make it reusable by Teammates 3 and 4 (for Transaction and Concurrency benchmarks).
- Note: [docs/phan-cong.html](file:///Users/qcl/personal/projects/BKMart/docs/phan-cong.html) referred to `topics/_bench/bench.js`, while [docs/viec-tung-thanh-vien.html](file:///Users/qcl/personal/projects/BKMart/docs/viec-tung-thanh-vien.html) referred to `topics/_tools/bench.mjs`. We provided **both paths** so any import or CLI command works seamlessly.

### How It Works
1. **As a CLI Script**:
   ```bash
   node topics/_tools/bench.mjs
   # or with custom runs:
   node topics/_tools/bench.mjs --runs=10
   ```
   When run directly, it connects to both Oracle and MongoDB, benchmarks 5 core BKMart queries (1 warmup + $N$ measured runs using high-resolution `performance.now()`), prints `avg`, `p95`, and `min` in milliseconds, and writes [topics/02-indexing/results/bench-summary.csv](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/results/bench-summary.csv).

2. **As a Reusable Library for TV3 & TV4**:
   Teammate 3 or 4 can import `runBench` and `writeCsv` in their own Node scripts:
   ```js
   import { runBench, writeCsv } from "../_tools/bench.mjs";

   const r1 = await runBench("Checkout with transaction", async () => {
     // ... run query or transaction ...
     return rowsAffected;
   }, { runs: 10, warmup: 1, meta: { dbms: "Oracle" } });

   writeCsv("03-transaction", "checkout-bench.csv", [r1]);
   ```

---

## 2. Big Data Generator (`database/seed/big.js`)

### What Was Required
- Generate **500k–1M products** and **1–2M orders** in batches (`executeMany` for Oracle, `insertMany` with `{ ordered: false }` for MongoDB).
- Use a **realistic skewed distribution** (a few popular categories and shops hold most products/orders, and prices are right-skewed).
- **Do not overwrite the web app's main tables** (`PRODUCTS`, `ORDERS`) so the website stays clean and fast.

### How We Built It
- **Separate Tables/Collections**: Creates `EXP_BIG_PRODUCTS` and `EXP_BIG_ORDERS` in Oracle (with `NOLOGGING` and `/*+ APPEND_VALUES */` direct-path batch inserts) and `exp_big_products` / `exp_big_orders` in MongoDB.
- **Ultra-Fast Deterministic PRNG (`Mulberry32`)**: Instead of calling `@faker-js/faker` millions of times (which bottlenecks Node.js CPU), we implemented a seeded Mulberry32 PRNG (`seed = 26102`) with power-law skew functions:
  - `skewedInt(1, 27, 2.4)`: Categories 1–5 receive the highest concentration of products, matching real e-commerce marketplaces.
  - `skewedPrice()`: Most products cost 50,000₫ – 600,000₫, while a long tail reaches up to 35,000,000₫.
- **Automatic Optimizer Statistics**: Runs `DBMS_STATS.GATHER_TABLE_STATS` on both Oracle tables as soon as batch loading finishes so the Oracle Cost-Based Optimizer has accurate row counts.

### How to Run It
```bash
# Default: 500,000 products + 1,000,000 orders
npm run db:big

# Custom smaller scale for a quick live demo during presentation (takes ~1 second!)
node database/seed/big.js --products=20000 --orders=50000

# Clean up EXP_BIG_* tables & collections afterwards to free disk space
node database/seed/big.js --clean
```
