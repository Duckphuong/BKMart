# Thiết kế CSDL BKMart

Tài liệu này là nguồn cho mục "Data requirements" (Chương 2) và "ERD + schema" (Chương 4) của báo cáo.
Script tương ứng: [database/oracle/01_schema.sql](../database/oracle/01_schema.sql),
[database/mongo/01_collections.js](../database/mongo/01_collections.js).

## 1. Phân bổ dữ liệu giữa 2 DBMS

| Dữ liệu | Đặt ở | Lý do |
|---|---|---|
| Người dùng, shop, danh mục | Oracle | Cấu trúc cố định, cần UNIQUE (email, tên shop), được nhiều bảng tham chiếu |
| Sản phẩm: giá, tồn kho, số đã bán | Oracle | Tồn kho bị trừ trong transaction checkout và flash sale, cần CHECK `stock >= 0` |
| Sản phẩm: mô tả, thuộc tính, biến thể, ảnh | MongoDB | Mỗi ngành hàng một bộ thuộc tính khác nhau; đọc nhiều, ít bị cập nhật đồng thời |
| Đơn hàng, chi tiết đơn, thanh toán, voucher | Oracle | Cần ACID, ràng buộc tiền tệ (`total = subtotal - discount + shipping_fee`), nhiều join khi thống kê |
| Flash sale | Oracle | Tranh chấp cao, cần khóa dòng và CHECK `sold <= quantity` |
| Đánh giá | MongoDB | Số lượng lớn, có ảnh, có phản hồi của shop nhúng bên trong; thống kê bằng aggregation |
| Giỏ hàng | MongoDB | 1 document/người dùng, sửa liên tục, có thể tự hết hạn (TTL) |
| Nhật ký hoạt động | MongoDB | Ghi rất nhiều, schema tự do |

Hai bên liên kết với nhau qua khóa số nguyên (`productId`, `userId`, `shopId`, `orderId`).
MongoDB không có khóa ngoại sang Oracle, nên tầng service của backend chịu trách nhiệm giữ nhất quán.
`products.rating_avg` / `rating_count` là bản cache từ `reviews` để trang tìm kiếm lọc theo rating mà không cần đọc Mongo.

## 2. ERD phần Oracle

```mermaid
erDiagram
    USERS ||--o| SHOPS : "sở hữu"
    USERS ||--o{ ORDERS : "đặt"
    SHOPS ||--o{ PRODUCTS : "bán"
    SHOPS ||--o{ ORDERS : "nhận"
    SHOPS |o--o{ VOUCHERS : "phát hành"
    CATEGORIES |o--o{ CATEGORIES : "cha của"
    CATEGORIES ||--o{ PRODUCTS : "phân loại"
    ORDERS ||--|{ ORDER_ITEMS : "gồm"
    PRODUCTS ||--o{ ORDER_ITEMS : "được mua"
    VOUCHERS |o--o{ ORDERS : "áp dụng"
    ORDERS ||--o| PAYMENTS : "thanh toán"
    PRODUCTS ||--o{ FLASH_SALES : "giảm giá"
    FLASH_SALES |o--o{ ORDER_ITEMS : "giá sale"
    FLASH_SALES ||--o{ FLASH_SALE_PURCHASES : "suất mua"
    USERS ||--o{ FLASH_SALE_PURCHASES : "mua"
    ORDERS ||--o{ FLASH_SALE_PURCHASES : "thuộc"

    USERS {
        NUMBER user_id PK
        VARCHAR2 email UK
        VARCHAR2 password_hash
        VARCHAR2 full_name
        VARCHAR2 phone
        VARCHAR2 role "BUYER|SELLER|ADMIN"
        VARCHAR2 status "ACTIVE|LOCKED"
        TIMESTAMP created_at
    }
    SHOPS {
        NUMBER shop_id PK
        NUMBER owner_id FK,UK
        VARCHAR2 name UK
        VARCHAR2 description
        VARCHAR2 address
        VARCHAR2 status
        TIMESTAMP created_at
    }
    CATEGORIES {
        NUMBER category_id PK
        NUMBER parent_id FK
        VARCHAR2 name
        VARCHAR2 slug UK
    }
    PRODUCTS {
        NUMBER product_id PK
        NUMBER shop_id FK
        NUMBER category_id FK
        VARCHAR2 name
        NUMBER price "> 0"
        NUMBER stock ">= 0"
        NUMBER sold_count
        NUMBER rating_avg "cache"
        NUMBER rating_count "cache"
        VARCHAR2 thumbnail_url
        VARCHAR2 status "ACTIVE|HIDDEN|BANNED"
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }
    VOUCHERS {
        NUMBER voucher_id PK
        VARCHAR2 code UK
        NUMBER shop_id FK "NULL = toàn sàn"
        VARCHAR2 discount_type "PERCENT|FIXED"
        NUMBER discount_value
        NUMBER min_order_value
        NUMBER max_discount
        NUMBER quantity
        NUMBER used_count "<= quantity"
        TIMESTAMP start_at
        TIMESTAMP end_at
    }
    ORDERS {
        NUMBER order_id PK
        NUMBER buyer_id FK
        NUMBER shop_id FK
        NUMBER voucher_id FK
        VARCHAR2 status "PENDING..CANCELLED"
        NUMBER subtotal
        NUMBER discount
        NUMBER shipping_fee
        NUMBER total
        VARCHAR2 receiver_name
        VARCHAR2 receiver_phone
        VARCHAR2 shipping_address
        VARCHAR2 note
        TIMESTAMP created_at
        TIMESTAMP updated_at
    }
    ORDER_ITEMS {
        NUMBER order_id PK,FK
        NUMBER product_id PK,FK
        NUMBER quantity
        NUMBER unit_price
        VARCHAR2 product_name
        NUMBER flash_sale_id FK
    }
    PAYMENTS {
        NUMBER payment_id PK
        NUMBER order_id FK,UK
        VARCHAR2 method "COD|BANK|EWALLET"
        NUMBER amount
        VARCHAR2 status
        TIMESTAMP paid_at
    }
    FLASH_SALES {
        NUMBER flash_sale_id PK
        NUMBER product_id FK
        NUMBER sale_price
        NUMBER quantity
        NUMBER sold "<= quantity"
        TIMESTAMP start_at
        TIMESTAMP end_at
    }
    FLASH_SALE_PURCHASES {
        NUMBER flash_sale_id PK,FK
        NUMBER user_id PK,FK
        NUMBER order_id FK
        TIMESTAMP purchased_at
    }
```

### Các quyết định thiết kế chính

- **1 đơn hàng thuộc đúng 1 shop.** Giỏ hàng có sản phẩm của 3 shop thì checkout tạo 3 đơn trong cùng một transaction, giống cách Shopee làm. Nhờ vậy người bán chỉ thấy đơn của mình, và thống kê doanh thu theo shop đơn giản hơn.
- **`order_items` lưu `unit_price` và `product_name` tại thời điểm mua**, vì sau này người bán có thể đổi giá hoặc đổi tên sản phẩm.
- **Ràng buộc nghiệp vụ đặt ngay trong CSDL** (`stock >= 0`, `sold <= quantity`, `used_count <= quantity`, công thức `total`). Dù code có lỗi race condition, DB vẫn chặn được dữ liệu sai. Đây là điểm dùng để so sánh trong topic 03/04, vì phía MongoDB validator không kiểm tra được ràng buộc giữa nhiều document.
- **`flash_sale_purchases` có PK `(flash_sale_id, user_id)`**: mỗi người mua tối đa 1 suất mỗi đợt.
- **Mọi khóa ngoại đều có index** ([02_base_indexes.sql](../database/oracle/02_base_indexes.sql)) để tránh khóa cả bảng con khi sửa bảng cha. Index phục vụ tìm kiếm thì để TV2 thiết kế.

## 3. Schema phần MongoDB

### `product_details`, 1 document cho mỗi `products.product_id`

```json
{
  "productId": 1024, "shopId": 12,
  "description": "Áo thun cotton 100%, form rộng...",
  "attributes": { "brand": "Coolmate", "material": "Cotton", "origin": "Việt Nam" },
  "variants": [
    { "sku": "1024-M-DEN", "options": { "size": "M", "color": "Đen" }, "priceDelta": 0 },
    { "sku": "1024-XL-TRANG", "options": { "size": "XL", "color": "Trắng" }, "priceDelta": 10000 }
  ],
  "images": ["https://.../1.jpg"], "tags": ["áo thun", "unisex"],
  "updatedAt": { "$date": "2026-10-19T08:00:00Z" }
}
```

Laptop thì `attributes` là `{ "cpu": "i5-1335U", "ram": "16GB", "ssd": "512GB" }`. Đây là ví dụ chính cho topic Storage.

### `reviews`

```json
{ "productId": 1024, "orderId": 5531, "userId": 88, "userName": "Minh Anh",
  "rating": 5, "comment": "Vải đẹp, giao nhanh", "images": [],
  "sellerReply": { "content": "Cảm ơn bạn!", "repliedAt": { "$date": "..." } },
  "createdAt": { "$date": "..." } }
```

Unique `(orderId, productId)`: mỗi sản phẩm trong một đơn chỉ được đánh giá 1 lần.
Review được **tách ra collection riêng, không nhúng** vào `product_details`, vì một sản phẩm bán chạy có thể có hàng chục nghìn review và sẽ vượt giới hạn 16MB của một document.

### `carts`

```json
{ "userId": 88,
  "items": [ { "productId": 1024, "shopId": 12, "quantity": 2, "selected": true, "addedAt": { "$date": "..." } } ],
  "updatedAt": { "$date": "..." } }
```

### `activity_logs`

```json
{ "userId": 88, "action": "SEARCH", "meta": { "keyword": "áo thun", "results": 132 }, "at": { "$date": "..." } }
```

Tất cả collection đều có `$jsonSchema` validator (`validationLevel: strict`). Không có validator thì MongoDB chấp nhận mọi document, kể cả document sai kiểu.
