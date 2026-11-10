# Teammate 2 (TV2) — App Features F3 & F4 Walkthrough

This guide explains how **Feature F3 (Product Search & Filtering)** and **Feature F4 (Product Detail & Reviews)** were built across the backend and frontend, how they satisfy the assignment's query-type requirements, and how they integrate your **Topic 02 Indexes** into the real application.

---

## 1. What the Assignment Required vs. What Was Built

| Feature & Query Types Required | Backend Implementation | Frontend Implementation |
|---|---|---|
| **F3 · Product Search & Filtering**<br>• Query types: **(d) Single-condition query**, **(e) Multi-condition combined query**<br>• DB: **Oracle (+ Mongo text)**<br>• Filter by keyword `q`, `categoryId` (parent category must include all child categories), `minPrice`, `maxPrice`, `minRating`, `inStock`<br>• Sort (`popular`, `newest`, `bestSelling`, `priceAsc`, `priceDesc`, `ratingDesc`) + Pagination (`OFFSET ... FETCH`)<br>• Only return `ACTIVE` products of `ACTIVE` shops | `GET /api/products`<br>• [products.routes.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.routes.js)<br>• [products.schema.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.schema.js)<br>• [products.controller.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.controller.js)<br>• [products.service.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.service.js)<br>• [products.repository.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.repository.js) | • [SearchPage.jsx](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/buyer/SearchPage.jsx) & [SearchPage.css](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/buyer/SearchPage.css)<br>• [CategoryPage.jsx](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/CategoryPage.jsx)<br>• [HomePage.jsx](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/HomePage.jsx) ("Gợi ý hôm nay" section) |
| **F4 · Product Detail & Reviews**<br>• Query types: **(a) Insert**, **(f) Join**, **(h) Aggregate**<br>• DB: **Mongo + Oracle**<br>• `GET /api/products/:id`: Oracle `PRODUCTS` + `SHOPS` + `CATEGORIES` + `FLASH_SALES` joined with Mongo `product_details`<br>• `GET /api/products/:id/reviews`: Paginated review list + 1–5 star distribution via Mongo `$group`<br>• `POST /api/products/:id/reviews`: Only buyers with a `DELIVERED` order containing the product can review; updates `rating_avg` & `rating_count` in Oracle | • `GET /api/products/:id`<br>• `GET /api/products/:id/reviews`<br>• `POST /api/products/:id/reviews`<br>All inside `backend/src/modules/products/` | • [ProductDetailPage.jsx](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/buyer/ProductDetailPage.jsx) & [ProductDetailPage.css](file:///Users/qcl/personal/projects/BKMart/frontend/src/pages/buyer/ProductDetailPage.css) |
| **Automated Smoke Tests**<br>• Verify combined filtering, sorting, parent category expansion, review distribution, and blocking unauthorized reviews | Added 6 end-to-end checks at the bottom of [smoke-test.js](file:///Users/qcl/personal/projects/BKMart/backend/scripts/smoke-test.js) (`npm run smoke`). | Verified production bundle with `npm --prefix frontend run build`. |

---

## 2. How Feature F3 Works Under the Hood (`GET /api/products`)

### Step 1: Hybrid Keyword Search (`MongoDB Text Index` → `Oracle Function-Based Index`)
When a buyer searches with a keyword `?q=cotton` or `?q=laptop`:
1. **`searchDetailIdsByKeyword(q)`** in [products.repository.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.repository.js#L21-L32) queries MongoDB's `product_details` collection using the **Text Index `ix_details_text`**:
   ```js
   col("product_details")
     .find({ $text: { $search: q } }, { projection: { _id: 0, productId: 1, score: { $meta: "textScore" } } })
     .sort({ score: { $meta: "textScore" } })
     .limit(100)
   ```
   This finds products whose **tags** (weight 10), **brand** (weight 5), or **description** (weight 1) match the keyword, even if the word isn't in the product title!
2. Those matching `productId`s are passed as bind variables (`:mid0, :mid1, ...`) into the Oracle SQL query, combined with `UPPER(p.name) LIKE '%' || UPPER(:q) || '%'` (backed by **`ix_products_upper_name`**).

### Step 2: Recursive Category Hierarchy (`START WITH ... CONNECT BY`)
In BKMart, categories have a 2-level tree (e.g., `Máy tính & Laptop` → `Laptop`, `Chuột`, `Bàn phím`).
When a user clicks a parent category, our SQL query in [products.repository.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.repository.js#L85-L89) automatically includes all child categories using Oracle's hierarchical query:
```sql
AND (:categoryId IS NULL OR p.category_id IN (
      SELECT category_id FROM categories
      START WITH category_id = :categoryId
      CONNECT BY PRIOR category_id = parent_id
    ))
```

### Step 3: Multi-Condition Filter, Active Flash Sale Price & Window Count
In a single round-trip to Oracle:
- Filters `p.status = 'ACTIVE' AND s.status = 'ACTIVE'`, `price BETWEEN :minPrice AND :maxPrice`, `rating_avg >= :minRating`, and `stock > 0`.
- Checks if the product is currently in an active Flash Sale (`SYSTIMESTAMP BETWEEN f.start_at AND f.end_at AND f.sold < f.quantity`) to return `sale_price`.
- Uses `COUNT(*) OVER () AS total_count` to get the total number of matching products alongside the paginated rows (`OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`), utilizing your **Topic 02 indexes** (`ix_products_cat_status_sold`, `ix_products_status_price`, `ix_products_status_created`).

---

## 3. How Feature F4 Works Under the Hood (`/api/products/:id`)

### 1) Polyglot Data Merging (`GET /api/products/:id`)
When opening `/products/:id`, [products.service.js](file:///Users/qcl/personal/projects/BKMart/backend/src/modules/products/products.service.js#L37-L95) runs 4 queries in parallel (`Promise.all`):
1. **Oracle (`findPublicById`)**: Joins `PRODUCTS`, `SHOPS`, `CATEGORIES`, and active `FLASH_SALES` to get core transactional data (price, stock, sold count, shop details).
2. **Oracle (`findAncestors`)**: Builds the category breadcrumb trail (`Trang chủ › Máy tính & Laptop › Laptop`).
3. **MongoDB (`findProductDetails`)**: Fetches flexible category-specific `attributes` (e.g. `{ cpu, ram, ssd }` or `{ size, color, material }`), `variants` (with SKU and `priceDelta`), `images`, `tags`, and `description`.
4. **MongoDB (`aggregateReviewStats`)**: Runs a `$match` + `$group` aggregation pipeline on `reviews` (backed by **`ix_reviews_prod_rating_date`**) to compute the exact count of 1★, 2★, 3★, 4★, and 5★ reviews and the average rating.

### 2) Verified Buyer Review Submission (`POST /api/products/:id/reviews`)
Writing a review touches **both databases**, so we enforce strict validation and compensation:
1. **Verify `DELIVERED` Order in Oracle**:
   `findDeliveredOrderIds(userId, productId)` joins `ORDERS` and `ORDER_ITEMS` (using **`ix_orders_buyer_status`** and **`ix_order_items_prod`**) to find all `DELIVERED` orders belonging to `req.user.id` that contain this product.
   - If the user has never bought/received the product → returns **`403 Forbidden`**.
2. **Verify Not Already Reviewed in MongoDB**:
   Checks `reviews` (using **`ix_reviews_user_prod_order`**) to see which of those delivered orders already have a review for this product.
   - If all delivered orders for this product have already been reviewed → returns **`409 Conflict`** (also enforced at the DB level by Mongo's unique index `uq_order_product` on `{ orderId: 1, productId: 1 }`).
3. **Write to Mongo + Update Rating Cache in Oracle (with Compensation)**:
   - Inserts the new review into MongoDB `reviews`.
   - Re-aggregates the new `ratingAvg` and `ratingCount` via `$group` and updates `PRODUCTS` in Oracle (`UPDATE products SET rating_avg = :ratingAvg, rating_count = :ratingCount WHERE product_id = :productId`).
   - If the Oracle update fails for any reason, the `catch` block automatically deletes the newly inserted MongoDB review document so the two databases never go out of sync!

---

## 4. How to Demo F3 & F4 in the Browser

```bash
# Terminal 1: Start Backend API (port 4000)
npm run dev:backend

# Terminal 2: Start Frontend Web App (port 5173)
npm run dev:frontend

# Terminal 3: Run Automated Smoke Tests
npm run smoke
```

1. **Home Page (`http://localhost:5173/`)**: Scroll down to **"Gợi ý hôm nay"** to see the live product grid and pagination.
2. **Category Page**: Click any category tile (or a parent category in breadcrumbs) to see products filtered by category and child categories.
3. **Search Page (`http://localhost:5173/search?q=laptop`)**:
   - Try searching by a product title word (`laptop`) or a MongoDB tag/material (`cotton`).
   - Use the left sidebar to filter by **Category**, **Price range** (or quick presets like `1 – 5 triệu`), **Minimum Rating (4★+)**, and **In Stock**, and switch between sort tabs (`Phổ biến`, `Mới nhất`, `Giá: Thấp → Cao`, etc.).
4. **Product Detail Page (`http://localhost:5173/products/4`)**:
   - Click between image thumbnails and **Variants** (watch the price adjust if a variant has a `+priceDelta`).
   - Log in as **`buyer1@bkmart.vn`** (password `123456`) and open a product from one of their delivered orders (e.g., `/products/4`) to see the **"Viết đánh giá của bạn"** form unlock automatically!
