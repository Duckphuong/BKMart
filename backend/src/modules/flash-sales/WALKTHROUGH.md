# Teammate 4 (TV4) — App Features F8 & F9 Walkthrough

This guide explains how **Feature F8 (Flash Sale)** and **Feature F9 (Statistics Dashboard)** were built across the backend and frontend, which query types they cover, and how **Topic 04 (Concurrency Control)** is integrated into the real application.

---

## 1. What the Assignment Required vs. What Was Built

| Feature & Query Types Required | Backend Implementation | Frontend Implementation |
|---|---|---|
| **F8 · Flash Sale**<br>• Query type: **(c) Update** + **Concurrency control**<br>• DB: **Oracle + Mongo** (activity log)<br>• Buy = create order + increase `sold` + insert `flash_sale_purchases` in **one transaction**<br>• 200 concurrent requests never sell more than the quantity; 1 slot per user (PK) | `GET /api/flash-sales/current`, `GET /api/flash-sales/:id`, `POST /api/flash-sales/:id/buy`<br>`GET`/`POST /api/admin/flash-sales`, `DELETE /api/admin/flash-sales/:id`<br>• [flash-sales.routes.js](flash-sales.routes.js)<br>• [flash-sales.schema.js](flash-sales.schema.js)<br>• [flash-sales.controller.js](flash-sales.controller.js)<br>• [flash-sales.service.js](flash-sales.service.js)<br>• [flash-sales.repository.js](flash-sales.repository.js) | • [FlashSalePage.jsx](../../../../frontend/src/pages/buyer/FlashSalePage.jsx) (countdown, "Đã bán x/y", buy dialog)<br>• [HomePage.jsx](../../../../frontend/src/pages/HomePage.jsx) (flash-sale strip)<br>• [AdminFlashSalesPage.jsx](../../../../frontend/src/pages/admin/AdminFlashSalesPage.jsx)<br>• Shared: [FlashSale.jsx](../../../../frontend/src/components/FlashSale.jsx) & [FlashSale.css](../../../../frontend/src/components/FlashSale.css) |
| **F9 · Statistics**<br>• Query types: **(f) Join**, **(g) Subquery**, **(h) Aggregate**<br>• Monthly revenue `SUM … GROUP BY TRUNC(created_at,'MM')`<br>• Products selling above average (**subquery**)<br>• Buyers who never ordered (**NOT EXISTS**)<br>• Revenue by shop (**JOIN**) | `GET /api/stats/admin/summary \| revenue \| top-products \| top-shops \| inactive-buyers`<br>`GET /api/stats/shop/summary \| revenue \| top-products`<br>All inside [backend/src/modules/stats/](../stats/) (routes → controller → service → repository, zod schema) | • [AdminHomePage.jsx](../../../../frontend/src/pages/admin/AdminHomePage.jsx), [AdminDashboardPage.jsx](../../../../frontend/src/pages/admin/AdminDashboardPage.jsx)<br>• [SellerHomePage.jsx](../../../../frontend/src/pages/seller/SellerHomePage.jsx), [SellerDashboardPage.jsx](../../../../frontend/src/pages/seller/SellerDashboardPage.jsx)<br>• Shared: [Stats.jsx](../../../../frontend/src/components/Stats.jsx) & [Stats.css](../../../../frontend/src/components/Stats.css) (SVG bar chart, no extra library) |
| **Automated Smoke Tests** | 8 end-to-end checks at the bottom of [smoke-test.js](../../../scripts/smoke-test.js) (`// ===== TV4 · F8 + F9 =====`) | Verified with `npm run build -w frontend` |

---

## 2. How F8 Buy Works (`POST /api/flash-sales/:id/buy`)

All steps run inside `withTransaction` on **one Oracle connection** ([flash-sales.service.js](flash-sales.service.js)):

```sql
-- 1. Reserve a slot: atomic conditional update (the winner of Topic 04)
UPDATE flash_sales SET sold = sold + 1
 WHERE flash_sale_id = :id AND sold < quantity
   AND SYSTIMESTAMP BETWEEN start_at AND end_at;      -- rowsAffected = 0  -> 409 "Đã hết suất"
-- 2. Take stock
UPDATE products SET stock = stock - 1, sold_count = sold_count + 1
 WHERE product_id = :productId AND stock >= 1;        -- rowsAffected = 0  -> 409 "hết hàng"
-- 3. INSERT orders (RETURNING order_id), order_items (flash_sale_id), payments
-- 4. INSERT flash_sale_purchases (PK flash_sale_id, user_id) -- duplicate -> ORA-00001 -> ROLLBACK -> 409
```

- **Why no oversell:** concurrent requests queue on the `flash_sales` row lock; after the lock is released Oracle re-evaluates `sold < quantity` on the newest row version, so once all slots are gone `rowsAffected = 0`.
- **Why one slot per user even with 5 clicks at once:** the early `hasPurchased` check only gives a friendly message; the real guard is the primary key, which rolls back the whole transaction (no stray order, no stock taken).
- **Last line of defence:** `CHECK (sold BETWEEN 0 AND quantity)` and `CHECK (stock >= 0)` in `01_schema.sql`.
- **Mongo:** each purchase writes an `activity_logs` entry (`FLASH_SALE_BUY`) after commit.

Measured result ([topics/04-concurrency/results/flash-sale-api.csv](../../../../topics/04-concurrency/results/flash-sale-api.csv)): 200 buyers / 10 slots → **10 × 201, 190 × 409, sold = 10/10**; 1 user × 5 simultaneous clicks → 1 success.

---

## 3. How F9 Queries Work ([stats.repository.js](../stats/stats.repository.js))

| Endpoint | Query type | SQL idea |
|---|---|---|
| `revenue` | (h) | `SUM(total) … GROUP BY TRUNC(created_at,'MM')`, empty months filled with 0 in the service |
| `top-products` | (g) + (f) + (h) | CTE `sales` groups `order_items ⋈ orders` by product; `WHERE x.qty > (SELECT AVG(qty) FROM sales)` |
| `inactive-buyers` | (g) | `WHERE role = 'BUYER' AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.buyer_id = u.user_id)`, paginated with `COUNT(*) OVER ()` |
| `top-shops` | (f) + (h) | `shops ⋈ users ⋈ orders GROUP BY shop … ORDER BY revenue DESC` |
| `summary` | (h) + (g) | One `SELECT … FROM dual` with scalar subqueries per KPI card |

`shopId = null` means the whole marketplace (admin); a seller only ever sees their own shop (`requireActiveShop(user.shopId)`).
