# 04-concurrency — Oracle vs MongoDB

> Người phụ trách: TV4. Viết theo mẫu [../_TEMPLATE.md](../_TEMPLATE.md). Phần lý thuyết, bảng số đo và kết luận sẽ được điền sau khi chạy các script dưới đây.

## Cách chạy

```bash
docker compose up -d                                   # Oracle + Mongo (replica set) healthy
npm run topic -- 04-concurrency                         # oracle/00_setup.sql, oracle/01_two_sessions.sh, mongo/01, mongo/02
node topics/04-concurrency/load/oversell-bench.mjs      # 200 request đồng thời x 4 cách x 2 DBMS -> results/oversell-bench.csv
npm run dev:backend                                     # terminal khác, rồi:
node topics/04-concurrency/load/flash-sale.mjs          # 200 người mua qua API thật -> results/flash-sale-api.csv
npm run topic -- 04-concurrency --cleanup --file=99     # dọn bảng/collection exp_*
```

Tham số: `oversell-bench.mjs --requests=200 --qty=10 --runs=5 --pool=50`, `flash-sale.mjs --users=200 --qty=10`.
Khi chạy `flash-sale.mjs` qua API, đặt `ORACLE_POOL_MAX=50` trong `.env` rồi khởi động lại backend (mặc định 10: request phải xếp hàng chờ connection, mức tranh chấp thấp hơn thực tế). Ghi rõ giá trị đã dùng vào bảng kết quả.

## Các script

| File | Nội dung | DBMS |
|---|---|---|
| `oracle/00_setup.sql` | Tạo `exp_flash_stock`, `exp_flash_orders`, `exp_flash_slots` | Oracle |
| `oracle/01_two_sessions.sh` | 2 session `sqlplus` thật chạy xen kẽ: lost update, sửa bằng UPDATE có điều kiện, non-repeatable read (READ COMMITTED) vs SERIALIZABLE + **ORA-08177**, người đọc không bị người ghi chặn, **deadlock ORA-00060**, `FOR UPDATE NOWAIT` (**ORA-00054**) và `SKIP LOCKED` | Oracle |
| `mongo/01_oversell_and_atomic.js` | Oversell khi đọc-rồi-ghi, `findOneAndUpdate` có điều kiện, optimistic locking bằng `version` | MongoDB |
| `mongo/02_write_conflict.js` | Snapshot read trong transaction, **WriteConflict** (`TransientTransactionError`) khi 2 transaction sửa cùng document, retry | MongoDB |
| `load/oversell-bench.mjs` | 200 request đồng thời tranh 10 suất: naive / UPDATE có điều kiện / `SELECT … FOR UPDATE` / SERIALIZABLE + retry (Oracle); naive / `$inc` có điều kiện / optimistic version / transaction + retry (Mongo). Đo số đơn, tồn kho cuối, thời gian, throughput, số lần retry | cả 2 |
| `load/flash-sale.mjs` | Load test API `POST /api/flash-sales/:id/buy` của ứng dụng + 1 người bấm 5 lần cùng lúc | Oracle (app) |

## Đưa topic vào ứng dụng (F8)

`backend/src/modules/flash-sales/` — mua 1 suất là 1 transaction Oracle:

1. `UPDATE flash_sales SET sold = sold + 1 WHERE flash_sale_id = :id AND sold < quantity AND SYSTIMESTAMP BETWEEN start_at AND end_at` — giữ suất bằng UPDATE nguyên tử có điều kiện (cách nhanh nhất và đúng trong thí nghiệm). Request đến sau chờ khóa dòng rồi Oracle đánh giá lại điều kiện, nên `rowsAffected = 0` khi hết suất.
2. `UPDATE products SET stock = stock - 1 … WHERE stock >= 1`
3. `INSERT` ORDERS, ORDER_ITEMS (`flash_sale_id`), PAYMENTS
4. `INSERT flash_sale_purchases` — PK `(flash_sale_id, user_id)` chặn 1 người mua 2 lần, kể cả khi bấm nhiều lần cùng lúc (ORA-00001 → ROLLBACK cả transaction → HTTP 409).

Lớp bảo vệ cuối: `CHECK (sold BETWEEN 0 AND quantity)` và `CHECK (stock >= 0)` trong `database/oracle/01_schema.sql`.
