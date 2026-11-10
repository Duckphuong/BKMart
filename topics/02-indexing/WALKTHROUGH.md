# Teammate 2 (TV2) — Topic 02: Indexing Walkthrough & Study Guide

> **Note**: [README.md](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/README.md) in this folder is the **official Vietnamese report chapter (Section 3.2)** to be merged into your team's final report. This `WALKTHROUGH.md` is your personal **English study guide** explaining what was required, how we built it, and how to present it.

---

## 1. What the Assignment Required vs. What Was Built

According to [docs/phan-cong.html](file:///Users/qcl/personal/projects/BKMart/docs/phan-cong.html) and [docs/viec-tung-thanh-vien.html](file:///Users/qcl/personal/projects/BKMart/docs/viec-tung-thanh-vien.html), here is every requirement for **Topic 02 (Indexing)** and where it is fulfilled:

| Assignment Requirement | How We Built It | Files Created / Updated |
|---|---|---|
| **1. Theory & Mechanisms (Oracle vs. MongoDB)**<br>• Oracle: B-tree (unique, composite, column order, index-only scan), Bitmap, Function-based (`UPPER(name)`), Invisible index<br>• MongoDB: Single-field, Compound + **ESR rule**, Multikey (`tags`), Text, Wildcard (`attributes.$**`), Partial, TTL, Covered query + `hint()` | Explained in detail with comparison tables in Section 1 of the Topic 02 report chapter, and demonstrated live in the SQL & JS scripts. | [topics/02-indexing/README.md](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/README.md) |
| **2. Mandatory Experiment: ≥ 5 Real BKMart Queries (Before vs. After Index)**<br>• Measure execution time (1 warmup + avg of 5 runs), rows/docs examined, execution plan (`DBMS_XPLAN` / `.explain("executionStats")`), and index storage size | Built **6 real BKMart query scenarios (Q1–Q6)** on **100,000 products/items** generated with the exact same deterministic formula on both Oracle and MongoDB so row counts match 100%. | • [00_overview.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/00_overview.sql) & [00_overview.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/00_overview.js)<br>• [01_btree_and_esr.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/01_btree_and_esr.sql) & [01_btree_and_esr.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/01_btree_and_esr.js)<br>• [02_specialized_indexes.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/02_specialized_indexes.sql) & [02_specialized_indexes.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/02_specialized_indexes.js) |
| **3. Mandatory Experiment: Write Overhead (0, 3, and 6 Indexes)**<br>• Insert 100k rows/docs with 0, 3, and 6 secondary indexes to prove indexes have a write & storage cost | Created dedicated benchmark scripts that bulk-insert 100,000 rows/docs and update 20,000 rows/docs at 0, 3, and 6 secondary indexes, measuring both time (ms) and disk space (KB). | • [03_write_overhead.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/03_write_overhead.sql)<br>• [03_write_overhead.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/03_write_overhead.js) |
| **4. Shared Benchmark & Big Data Tools**<br>• `bench.mjs` / `bench.js`: run queries $N$ times, skip 1st cold run, compute avg & p95, export CSV<br>• `big.js`: generate 500k–1M products & 1–2M orders in batches with skewed distributions | Built the CLI/library benchmark tool and exported [bench-summary.csv](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/results/bench-summary.csv), plus the fast Mulberry32 PRNG batch generator for `EXP_BIG_PRODUCTS` & `EXP_BIG_ORDERS`. | • [topics/_tools/bench.mjs](file:///Users/qcl/personal/projects/BKMart/topics/_tools/bench.mjs)<br>• [topics/_bench/bench.js](file:///Users/qcl/personal/projects/BKMart/topics/_bench/bench.js)<br>• [database/seed/big.js](file:///Users/qcl/personal/projects/BKMart/database/seed/big.js) |
| **5. Integrate Indexes into the BKMart App (for +2 Bonus)**<br>• Put production search/review indexes into migration files and use them in F3 & F4 | Created Oracle & Mongo index migration scripts, wired them into `npm run db:schema`, and used them in `/api/products`. | • [12_search_indexes.sql](file:///Users/qcl/personal/projects/BKMart/database/oracle/12_search_indexes.sql)<br>• [02_search_indexes.js](file:///Users/qcl/personal/projects/BKMart/database/mongo/02_search_indexes.js)<br>• [schema.js](file:///Users/qcl/personal/projects/BKMart/database/seed/schema.js) |

---

## 2. Deep Dive: How Each Experiment Works & What the Numbers Show

### Experiment 0: Inspecting BKMart's Real Application Indexes (`00_overview`)
- **What it does**:
  - On **Oracle** ([00_overview.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/00_overview.sql)): Queries `USER_INDEXES`, `USER_IND_COLUMNS`, `USER_IND_EXPRESSIONS`, and `USER_SEGMENTS` after running `DBMS_STATS.GATHER_SCHEMA_STATS`.
  - On **MongoDB** ([00_overview.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/00_overview.js)): Queries `getIndexes()` and `collStats` across `product_details`, `reviews`, `carts`, and `activity_logs`.
- **Key Takeaway**:
  - Even on small sample data, Oracle has **30 indexes** (PKs, UNIQUEs, 12 Foreign Key indexes from TV1, and 5 Search indexes from TV2).
  - Note for presentation: **Oracle does NOT automatically index Foreign Keys** (only Primary and Unique keys). Our search indexes (`IX_PRODUCTS_CAT_STATUS_SOLD`, `IX_PRODUCTS_UPPER_NAME`, etc.) show up as `FUNCTION-BASED NORMAL` in Oracle because `DESC` columns and `UPPER(name)` are stored as hidden virtual expressions (`SYS_NC...$`).

---

### Experiment 1: B-Tree, Function-Based, ESR Rule & Covering Queries (`01_btree_and_esr`)
Both [oracle/01_btree_and_esr.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/01_btree_and_esr.sql) and [mongo/01_btree_and_esr.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/01_btree_and_esr.js) generate **100,000 products** using the exact same mathematical formula (`i = 1..100000`), so every query returns the exact same number of rows on both databases:

#### Q1 — Case-Insensitive Name Prefix Search (`141 matching products`)
- **Scenario**: Buyer searches for `"Laptop Gaming Asus ROG 88..."`.
- **What happens in Oracle**:
  - Without index: `TABLE ACCESS FULL` takes **17.90 ms** (Cost 296).
  - With a normal B-tree index on `(name)`: Still does a **`TABLE ACCESS FULL` (18.85 ms)**! Why? Because the query uses `WHERE UPPER(name) LIKE 'LAPTOP...'`, and wrapping a column in a function (`UPPER`) disables a standard B-tree index.
  - With a **Function-Based Index** `ON exp_idx_products(UPPER(name))`: Drops to **0.04 ms** (**447× faster**, Cost 41) using `INDEX RANGE SCAN`.
- **What happens in MongoDB**:
  - Without index: `COLLSCAN` examines all `100,000` docs (**36.60 ms**).
  - With `{ name: 1 }` index and anchored prefix regex `/^Laptop Gaming Asus ROG 88/`: Uses `IXSCAN`, examining only **142 keys** (**9.40 ms**).
  - *Gotcha demonstrated*: An unanchored regex `/Asus ROG 88/` (without `^`) still scans all **100,000 index keys** (`51 ms`).

#### Q2 — Multi-Condition Filter + Sort: The ESR Rule (`Top 20 best-selling active products in Category 5 priced 500k–3M`)
This is the centerpiece of your indexing demo. **ESR** stands for **Equality → Sort → Range**:
1. **No Index**:
   - Oracle: `TABLE ACCESS FULL` + `SORT ORDER BY STOPKEY` (**1.86 ms**, Cost 297).
   - MongoDB: `COLLSCAN` + in-memory `SORT` examining 100,000 docs (**34.00 ms**).
2. **Wrong Column Order (`Equality → Range → Sort`: `category_id, status, price, sold_count DESC`)**:
   - Because `price` is a range (`BETWEEN 500000 AND 3000000`), putting `price` before `sold_count` breaks the sort order of `sold_count`!
   - Both Oracle (`SORT ORDER BY STOPKEY`, Cost 173) and MongoDB (`FETCH <- SORT <- IXSCAN`, examining **500 keys**) are forced to read all 500 products in that price range and sort them in memory.
3. **Correct ESR Order (`Equality → Sort → Range`: `category_id, status, sold_count DESC, price`)**:
   - Both databases jump to `(category_id=5, status='ACTIVE')`, read items already sorted by `sold_count DESC`, check if `price` is between 500k and 3M, and **stop immediately as soon as 20 items are found**!
   - The in-memory `SORT` stage disappears completely: Oracle Cost drops from **173 → 25** (**0.03 ms**), and MongoDB examines only **33 keys** instead of 500 (**1.00 ms**).

#### Q3 — Covering Query / Index-Only Scan (`500 matching rows`)
- When a query only requests columns that are already inside the index (`category_id, sold_count, price`):
  - **Oracle** eliminates `TABLE ACCESS BY INDEX ROWID`—the plan is a pure `INDEX RANGE SCAN` (Cost drops from **25 → 8**).
  - **MongoDB** (when `_id: 0` is set in projection) switches to `PROJECTION_COVERED` with **`totalDocsExamined = 0`** (**2.60 ms** vs **4.20 ms**).

#### Invisible Index Demo (Oracle)
- Running `ALTER INDEX ix_exp_esr INVISIBLE` makes the optimizer immediately revert to `TABLE ACCESS FULL` without dropping the index from disk. Running `ALTER INDEX ix_exp_esr VISIBLE` restores it instantly.

---

### Experiment 2: Specialized Indexes (`02_specialized_indexes`)
Both [oracle/02_specialized_indexes.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/02_specialized_indexes.sql) and [mongo/02_specialized_indexes.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/02_specialized_indexes.js) test specialized index types on **100,000 rows/documents**:

- **Q4a — Oracle Bitmap Index vs. B-Tree on Low-Cardinality Columns** (`status = 'DELIVERED' AND payment_method = 'EWALLET' AND region = 'HCM'`, 6,666 rows):
  - 3 separate B-Tree indexes take **7,168 KB** and run in **7.18 ms**.
  - 3 **Bitmap Indexes** take only **384 KB** (**18.6× smaller!**) and combine bitmaps in **0.21 ms** (**34× faster**).
- **Q4b — Partial Index (MongoDB) vs. Filtered Function-Based Index (Oracle)**:
  - Only 5% of orders (5,000 / 100,000) have `status = 'PENDING'`.
  - In **MongoDB**, `partialFilterExpression: { status: "PENDING" }` shrinks the index from **892 KB → 64 KB** (**92.8% smaller**).
  - In **Oracle**, since B-Tree indexes ignore completely `NULL` keys, `CREATE INDEX ... ON (CASE WHEN status = 'PENDING' THEN item_id END)` shrinks the index from **3,072 KB → 128 KB** (**95.8% smaller**).
- **Q5 — Dynamic Product Attributes (`brand = 'Asus' AND ram = '16GB'`, 5,000 rows)**:
  - **Oracle**: Uses a **Function-Based JSON Index** on `JSON_VALUE(attrs, '$.brand')` and `JSON_VALUE(attrs, '$.ram')`, cutting query time from **16.18 ms → 0.19 ms**. However, you must know the exact JSON paths (`$.brand`, `$.ram`) ahead of time.
  - **MongoDB**: Uses a **Wildcard Index (`{ "attributes.$**": 1 }`)**, cutting query time from **43.40 ms → 19.00 ms** (`COLLSCAN` → `IXSCAN`) **without needing to know what attributes future categories will have**.
- **Q6 — Multikey Array Index & Full-Text Search (`4,000 matching rows`)**:
  - **Multikey Index (`{ tags: 1 }`)** in MongoDB speeds up tag lookups (`tags: "waterproof"`) from **44.80 ms → 1.80 ms** (**25× faster**).
  - **Text Index (`$text`)** in MongoDB speeds up mid-string phrase search (`"chong nuoc"`) from **46.00 ms (`COLLSCAN`) → 13.00 ms (`TEXT_MATCH <- IXSCAN`)**, whereas in SQL `LIKE '%chong nuoc%'` has a leading `%` wildcard and is forced into a **27.17 ms `TABLE ACCESS FULL`**.
  - **TTL Index** (`expireAfterSeconds: 2592000`) on `updatedAt` automatically purges abandoned carts after 30 days.

---

### Experiment 3: Write Overhead (`03_write_overhead`)
Both [oracle/03_write_overhead.sql](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/oracle/03_write_overhead.sql) and [mongo/03_write_overhead.js](file:///Users/qcl/personal/projects/BKMart/topics/02-indexing/mongo/03_write_overhead.js) measure the cost of inserting 100,000 rows and updating 20,000 rows as we add more indexes:

| Number of Secondary Indexes | Oracle INSERT 100k | Oracle UPDATE 20k | Oracle Index Size | Mongo INSERT 100k | Mongo UPDATE 20k | Mongo Index Size |
|---|---|---|---|---|---|---|
| **0 secondary indexes** (PK / `_id` only) | 380 ms (1.0×) | 139 ms (1.0×) | 2,048 KB | 1,098 ms (1.0×) | 322 ms (1.0×) | 2,708 KB |
| **3 secondary indexes** | 1,852 ms (4.9×) | 307 ms (2.2×) | 21,504 KB | 1,757 ms (1.6×) | 491 ms (1.5×) | 12,304 KB |
| **6 secondary indexes** | **3,620 ms (9.5×)** | **1,278 ms (9.2×)** | **37,888 KB** | **2,912 ms (2.7×)** | **793 ms (2.5×)** | **23,104 KB** |

---

## 3. Quick Commands for Your Live Demo

```bash
# 1. Run all Topic 02 Indexing experiments (Oracle + MongoDB) and save outputs to results/
npm run topic -- 02-indexing

# 2. Clean up temporary EXP_IDX_* tables/collections after demoing
npm run topic -- 02-indexing --file=99 --cleanup
```
