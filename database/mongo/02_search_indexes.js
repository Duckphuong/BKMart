// =====================================================================
// TV2 (Topic 02 · Indexing -> Ứng dụng F3, F4)
// Index MongoDB phục vụ tìm kiếm toàn văn (F3) và truy vấn/thống kê đánh giá (F4).
// Chạy: docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/mongo/02_search_indexes.js
// =====================================================================

// 1. Text index trên product_details (tags, mô tả, thương hiệu) phục vụ tìm kiếm từ khóa kết hợp ở F3.
//    Dùng default_language: "none" để giữ nguyên từ tiếng Việt, không cắt đuôi kiểu tiếng Anh.
db.product_details.createIndex(
  { tags: "text", "attributes.brand": "text", description: "text" },
  { name: "ix_details_text", default_language: "none", weights: { tags: 10, "attributes.brand": 5, description: 1 } }
);

// 2. Multikey index trên mảng tags của product_details
db.product_details.createIndex({ tags: 1 }, { name: "ix_details_tags" });

// 3. Compound index theo quy tắc ESR (Equality -> Sort -> Range) cho danh sách review của sản phẩm (F4):
//    - Lọc theo productId (+ tùy chọn rating), sắp xếp mới nhất (createdAt: -1)
//    - Phục vụ luôn pipeline $match + $group thống kê phân bố 1..5 sao
db.reviews.createIndex(
  { productId: 1, rating: 1, createdAt: -1 },
  { name: "ix_reviews_prod_rating_date" }
);

db.reviews.createIndex(
  { productId: 1, createdAt: -1 },
  { name: "ix_reviews_prod_date" }
);

// 4. Index kiểm tra các đơn hàng người mua đã viết đánh giá cho sản phẩm (F4)
db.reviews.createIndex(
  { userId: 1, productId: 1, orderId: 1 },
  { name: "ix_reviews_user_prod_order" }
);

print(">> 02_search_indexes.js: tao index tim kiem & review xong");
