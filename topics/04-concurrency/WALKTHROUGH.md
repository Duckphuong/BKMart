# Teammate 4 (TV4) — Topic 04: Concurrency Control Walkthrough & Study Guide

> **Note**: [README.md](README.md) in this folder is the **official Vietnamese report chapter (Section 3.4)** to be merged into the final report. This `WALKTHROUGH.md` is the personal **English study guide** explaining what was required, how it was built, and how to present it.

---

## 1. What the Assignment Required vs. What Was Built

| Assignment Requirement | How We Built It | Files Created / Updated |
|---|---|---|
| **1. Theory (Oracle vs. MongoDB)**<br>• Lost update, dirty read, non-repeatable read, phantom<br>• Oracle: MVCC/undo, isolation levels, row locks, `FOR UPDATE [NOWAIT \| SKIP LOCKED]`, ORA-00060<br>• MongoDB: document-level atomicity, snapshot isolation, WriteConflict, optimistic `version` | Section 1 of the report chapter, demonstrated live by the scripts below. | [README.md](README.md) |
| **2. Two-session demos** (lost update, non-repeatable read RC vs SERIALIZABLE, reader not blocked by writer, deadlock) | A bash script starts **two real `sqlplus` processes in parallel** inside the container and interleaves them with `DBMS_SESSION.SLEEP`. Every log line has a timestamp. | [oracle/00_setup.sql](oracle/00_setup.sql), [oracle/01_two_sessions.sh](oracle/01_two_sessions.sh) |
| **3. Screenshots of ORA-08177, ORA-00060, Mongo write conflict** | Captured as text in `results/` (ORA-08177, ORA-00060, ORA-00054, WriteConflict code 112). | [results/oracle-01_two_sessions.txt](results/oracle-01_two_sessions.txt), [results/mongo-02_write_conflict.txt](results/mongo-02_write_conflict.txt) |
| **4. Mandatory: flash-sale oversell, 4 approaches, 200 concurrent requests** | Node script fires 200 concurrent attempts per approach, 1 warmup + 5 measured runs, on both DBMS. Reports orders, final stock, time, throughput, retries. | [load/oversell-bench.mjs](load/oversell-bench.mjs) → [results/oversell-bench.csv](results/oversell-bench.csv) |
| **5. Load test against the real API** | Creates a fresh flash sale, registers 200 buyers, fires 200 `POST /buy` at once, checks `sold`, plus 1 user clicking 5 times. | [load/flash-sale.mjs](load/flash-sale.mjs) → [results/flash-sale-api.csv](results/flash-sale-api.csv) |
| **6. Integrate into the app (F8)** | The buy API uses the winning approach (conditional `UPDATE`) inside one Oracle transaction. | [backend/src/modules/flash-sales/](../../backend/src/modules/flash-sales/) |

---

## 2. How to Run

```bash
docker compose up -d && npm run db:reset
npm run topic -- 04-concurrency                    # 00_setup.sql, 01_two_sessions.sh (~3 min), mongo/01, mongo/02
node topics/04-concurrency/load/oversell-bench.mjs  # --requests=200 --qty=10 --runs=5 --pool=50
# set ORACLE_POOL_MAX=50 in .env, then: npm run dev:backend
node topics/04-concurrency/load/flash-sale.mjs      # --users=200 --qty=10
npm run topic -- 04-concurrency --file=99 --cleanup
```

Connection settings come from `.env` (via `database/seed/config.js` for Node scripts and the container's `APP_USER` / `APP_USER_PASSWORD` for the bash script). No password is written in the scripts.

---

## 3. What the Numbers Show (and what to say in the presentation)

1. **Without control both DBMS oversell** — 200 orders for 10 slots in 5/5 runs. The bug is "read then write" in application code, not the database.
2. **Conditional atomic update wins on both** — Oracle 110 ms / 1,816 req/s, MongoDB 103 ms / 1,941 req/s, zero retries. Why it is correct in Oracle: when an `UPDATE` waits for a row lock, Oracle **re-evaluates the `WHERE` clause on the newest version** (statement restart), so `stock > 0` fails once stock hits 0.
3. **Pessimistic `FOR UPDATE`** is correct but holds the lock across a network round-trip (406 ms).
4. **SERIALIZABLE** is correct but needs ~460 retries per run due to ORA-08177.
5. **MongoDB transactions under heavy contention are the slowest** (3,447 ms, ~1,945 retries): MongoDB does not queue writers, it throws WriteConflict and the driver retries.
6. **Deadlock demo**: Oracle detects the cycle in ~3 s and kills one statement with ORA-00060. Fix: always lock products in ascending `product_id`.

**Conclusion for BKMart**: flash-sale stock lives in **Oracle**, controlled by `UPDATE … WHERE sold < quantity` inside one transaction, with `CHECK (sold BETWEEN 0 AND quantity)` and PK `(flash_sale_id, user_id)` as the last line of defence.
