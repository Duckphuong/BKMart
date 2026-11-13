# Teammate 2 (TV2) — Topic 05: Query Processing (Bonus) Walkthrough & Study Guide

> **Note**: [README.md](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/README.md) in this folder is the **official Vietnamese report chapter (Section 3.5 — Bonus)** to be merged into your team's final report. This `WALKTHROUGH.md` is your personal **English study guide** explaining what was required, how we built it, and how to present it.

---

## 1. What the Assignment Required vs. What Was Built

According to [docs/phan-cong.html](file:///Users/qcl/personal/projects/BKMart/docs/phan-cong.html) and [docs/viec-tung-thanh-vien.html](file:///Users/qcl/personal/projects/BKMart/docs/viec-tung-thanh-vien.html), your team is completing the **2 bonus topics** (`06-backup-recovery` by TV1, and `05-query-processing` by TV2) to earn the **+2 bonus points**.

Here is what Topic 05 required and how we solved it:

| Assignment Requirement | How We Built It | Files Created |
|---|---|---|
| **1. Oracle Query Processing**<br>• Parse → Optimize (CBO) → Execute<br>• Statistics collection with `DBMS_STATS` & warning when stats/histograms are missing<br>• Join algorithms: Nested Loops (`USE_NL`), Hash Join (`USE_HASH`), Sort-Merge Join (`USE_MERGE`) + Optimizer Hints | • Built a **Hard Parse vs. Soft Parse (Bind Variable)** benchmark over 1,000 queries.<br>• Built a **Skewed Data + Histogram (`DBMS_STATS`)** experiment showing how missing histograms trick CBO into picking the wrong plan.<br>• Built a **3-Join Algorithm comparison** on both small OLTP queries and large OLAP queries using Hints (`USE_NL`, `USE_HASH`, `USE_MERGE`). | • [01_parse_and_stats.sql](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/oracle/01_parse_and_stats.sql)<br>• [02_join_algorithms.sql](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/oracle/02_join_algorithms.sql)<br>• [99_cleanup.sql](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/oracle/99_cleanup.sql) |
| **2. MongoDB Query Processing**<br>• Query Planner, candidate plan trial, Plan Cache<br>• Aggregation Pipeline optimization (pushing `$match` to the front, `$sort` + `$limit` Top-K coalescing)<br>• `$lookup` joins | • Demonstrated MongoDB's **Empirical Multi-Plan Trial** (`explain("allPlansExecution")`) showing `winningPlan` vs. `rejectedPlans` and inspecting `getPlanCache().list()`.<br>• Benchmarked unoptimized vs. optimized Aggregation Pipelines (`$match` pushdown and `$sort` + `$limit`). | • [01_planner_and_pipeline.js](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/mongo/01_planner_and_pipeline.js)<br>• [99_cleanup.js](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/mongo/99_cleanup.js) |
| **3. Mandatory 3-Way Comparison: "Orders + Items + Shop"**<br>• Compare: 1) Oracle `JOIN`, 2) MongoDB `$lookup` (normalized), and 3) MongoDB Embedded Documents | Created the exact same dataset (**500 shops + 50,000 orders + 100,000 order items**) in both Oracle and MongoDB (normalized & embedded) and measured both OLTP (1 buyer's orders) and OLAP (city revenue aggregation across all 50,000 orders). | • [02_join_algorithms.sql](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/oracle/02_join_algorithms.sql)<br>• [02_lookup_vs_embedding.js](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/mongo/02_lookup_vs_embedding.js)<br>• [README.md](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/README.md) |

---

## 2. Deep Dive: How Each Experiment Works & What the Numbers Show

### Experiment 1A (Oracle): Hard Parse vs. Soft Parse & `DBMS_STATS` Histograms ([oracle/01_parse_and_stats.sql](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/oracle/01_parse_and_stats.sql))

#### 1) Hard Parse (String Concatenation) vs. Soft Parse (Bind Variables `:id`)
- **What we tested**: Executed `SELECT total FROM exp_qp_stats WHERE order_id = ...` **1,000 times** in a loop:
  - **Hard Parse** (`'WHERE order_id = ' || i`): Every query string looks unique to Oracle, forcing it to parse, optimize (run CBO), and allocate a new cursor in the Shared Pool 1,000 times → **897.22 ms**.
  - **Soft Parse** (`'WHERE order_id = :id' USING i`): Oracle parses and optimizes the query **once**, then reuses the cached execution plan 999 times → **10.90 ms** (**82.3× faster!**).
- **Presentation connection**: This proves why your team's coding rule ("SQL luôn dùng bind variable `:id`, không nối chuỗi") is critical not just for preventing SQL Injection, but also for **82× better CPU/parse performance**.

#### 2) Why `DBMS_STATS` & Histograms Matter on Skewed Data
- **What we tested**: Created `EXP_QP_STATS` (50,000 orders) with a heavily skewed `status` column:
  - `PENDING` = **1%** (500 rows)
  - `CANCELLED` = **4%** (2,000 rows)
  - `DELIVERED` = **95%** (47,500 rows)
- **Without a Histogram (`METHOD_OPT => 'FOR ALL COLUMNS SIZE 1'`)**:
  - Oracle only knows there are 50,000 rows and 3 distinct statuses. It divides $50,000 / 3 = 16,667$ and assumes `PENDING` has **16,667 rows (33.3%)**!
  - Because it thinks 1/3 of the table matches, CBO **ignores the index** and picks a slow `TABLE ACCESS FULL` (0.78 ms).
- **With a Frequency Histogram (`FOR COLUMNS SIZE 254 status`)**:
  - CBO sees the exact distribution:
    - For `status = 'PENDING'` (500 rows): CBO estimates `Rows = 500` and picks **`INDEX RANGE SCAN`** (**0.03 ms** — **26× faster**).
    - For `status = 'DELIVERED'` (47,500 rows): CBO estimates `Rows = 47500` and rightly picks **`TABLE ACCESS FULL`** (**0.84 ms**), because reading 95% of a table via random index lookups is slower (**1.06 ms** when forced with `/*+ INDEX */`).

---

### Experiment 1B (MongoDB): Multi-Plan Trial, Plan Cache & Pipeline Optimization ([mongo/01_planner_and_pipeline.js](file:///Users/qcl/personal/projects/BKMart/topics/05-query-processing/mongo/01_planner_and_pipeline.js))

#### 1) How MongoDB Chooses an Execution Plan (No Histograms!)
- Unlike Oracle's statistics-based CBO, MongoDB uses an **Empirical Multi-Plan Trial**:
  - When we query `find({ shopId: 10, status: "DELIVERED" }).sort({ total: -1 })` with 3 candidate indexes (`{status:1}`, `{shopId:1}`, and `{shopId:1, status:1, total:-1}`), MongoDB runs all 3 candidate plans in parallel for a short trial period (`~100 works`).
  - Candidate #1 (`ix_shop_status_total`) finishes without an in-memory `SORT` stage and achieves **`score = 2.9903`**, beating Candidates #2 and #3 (`score = 1.0001`, which both hit a blocking `SORT` stage).
  - MongoDB caches Candidate #1 in the **Plan Cache** (`db.exp_qp_stats.getPlanCache().list()`) for future queries of the same shape.

#### 2) Aggregation Pipeline Optimization (50,000 orders)
- **Rule 1 — Push `$match` to the very front**:
  - *Unoptimized (Pipeline A)*: Computes `$project` fields first, then filters with `$match` → forces a full collection scan (`COLLSCAN` on 50,000 docs) → **86.20 ms**.
  - *Optimized (Pipeline B)*: Places `$match: { shopId: 10, status: "DELIVERED" }` first → uses `IXSCAN` on `ix_shop_status_total` (reads only 100 docs) → **3.40 ms** (**25.4× faster**).
- **Rule 2 — Always pair `$sort` with `$limit` (Top-K Coalescing)**:
  - *Unoptimized (Pipeline C)*: Sorts all 50,000 docs in memory before slicing 10 → **338.80 ms**.
  - *Optimized (Pipeline D)*: Puts `{ $limit: 10 }` immediately after `{ $sort: { total: -1 } }` → MongoDB coalesces them into a bounded 10-element heap sort → **15.80 ms** (**21.4× faster**).

---

### Experiment 2: Join Algorithms & The 3-Way Join Comparison (`02_join_algorithms.sql` & `02_lookup_vs_embedding.js`)

We loaded **500 shops**, **50,000 orders**, and **100,000 order items** (2 items per order) into both Oracle and MongoDB:

#### Part A: Comparing Oracle's 3 Join Algorithms (`Nested Loops` vs. `Hash Join` vs. `Sort-Merge Join`)

| Workload | CBO Default Choice | `USE_NL` (Nested Loops) | `USE_HASH` (Hash Join) | `USE_MERGE` (Sort-Merge) | Why? |
|---|---|---|---|---|---|
| **Scenario A (OLTP Small Join)**: Fetch 1 buyer's 20 orders + 40 items + shop | **0.06 ms** (`NESTED LOOPS`) | **0.08 ms** | 8.58 ms (143× slower) | 24.45 ms (407× slower) | For 20 orders, probing the primary key index 20 times in a loop is instant. Building a hash table over 100,000 items is wasted work. |
| **Scenario B (OLAP Large Join)**: Revenue by city across all 50,000 orders + 100,000 items + 500 shops | **24.25 ms** (`HASH JOIN` + `VW_GBC`) | 70.54 ms (3.4× slower) | **20.75 ms** | 59.06 ms (2.8× slower) | Scanning both tables sequentially once and joining in memory via a hash table is **3.4× faster** than doing 50,000 random index lookups. |

#### Part B: Comparing the 3 Ways to Query "Orders + Items + Shop" (Oracle vs. MongoDB)

| Approach | Scenario A: 1 Buyer's 20 Orders + Items + Shop (OLTP) | Scenario B: City Revenue Across 50,000 Orders + 100,000 Items (OLAP) | Verdict for BKMart |
|---|---|---|---|
| **1. Oracle `JOIN` (3 Normalized Tables)** | **0.06 ms** (Nested Loops) | **20.75 ms** (Hash Join) | **Best overall**: Handles both single-user order history (F7) and full-platform revenue analytics (F9) effortlessly while enforcing FK/CHECK constraints. |
| **2a. MongoDB `$lookup` (Normalized — NO index on `items.orderId`)** | **822.00 ms** (scans $20 \times 100,000$ docs!) | Extremely slow (minutes) | Classic pitfall: forgetting the foreign-key index turns `$lookup` into $O(N \times M)$ collection scans. |
| **2b. MongoDB `$lookup` (Normalized — WITH index on `items.orderId`)** | **3.80 ms** (216× faster than unindexed) | **2,495.00 ms** (**120× slower** than Oracle Hash Join!) | Fine for fetching 1 user's orders, but terrible for analytical joins across 50,000 orders because `$lookup` executes 50,000 separate indexed nested-loop lookups. |
| **3. MongoDB Embedded (`shop` + `items[]` inside each Order document)** | **2.20 ms** (single collection read, no join!) | **88.40 ms** (`$match` + `$unwind` + `$group`, **28× faster** than `$lookup`) | Fast and compact on disk (4.3 MB vs 5.9 MB), which is why BKMart embeds `items[]` inside `carts`! However, for `ORDERS`, relational integrity with `PRODUCTS` stock and `VOUCHERS` makes Oracle the better choice. |

---

## 3. Quick Commands for Your Live Demo

```bash
# Run all Topic 05 Query Processing experiments (Oracle + MongoDB)
npm run topic -- 05-query-processing

# Clean up temporary EXP_QP_* tables/collections
npm run topic -- 05-query-processing --file=99 --cleanup
```
