// =====================================================================
// BKMart — MongoDB schema (dữ liệu linh hoạt)
// Chạy:  docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/mongo/01_collections.js
// Chạy lại nhiều lần được: collection đã có thì chỉ cập nhật validator.
// Liên kết sang Oracle bằng productId / userId / shopId / orderId (số nguyên).
// Index tìm kiếm (text, compound, TTL, ...) do TV2 thiết kế ở topics/02-indexing.
// =====================================================================

const intType = { bsonType: ["int", "long"] };

const schemas = {
  // Thông tin chi tiết sản phẩm: mỗi ngành hàng có thuộc tính khác nhau
  product_details: {
    bsonType: "object",
    required: ["productId", "shopId", "attributes", "updatedAt"],
    properties: {
      productId: intType,
      shopId: intType,
      description: { bsonType: "string", maxLength: 20000 },
      attributes: { bsonType: "object", description: "vd { brand, material } hoặc { cpu, ram }" },
      images: { bsonType: "array", maxItems: 9, items: { bsonType: "string" } },
      variants: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["sku", "options"],
          properties: {
            sku: { bsonType: "string" },
            options: { bsonType: "object", description: "vd { size: 'M', color: 'Đen' }" },
            priceDelta: intType,
          },
        },
      },
      tags: { bsonType: "array", items: { bsonType: "string" } },
      updatedAt: { bsonType: "date" },
    },
  },

  // Đánh giá: tách collection riêng (không nhúng vào sản phẩm) vì số lượng không giới hạn
  reviews: {
    bsonType: "object",
    required: ["productId", "orderId", "userId", "rating", "createdAt"],
    properties: {
      productId: intType,
      orderId: intType,
      userId: intType,
      userName: { bsonType: "string" },
      rating: { bsonType: "int", minimum: 1, maximum: 5 },
      comment: { bsonType: "string", maxLength: 2000 },
      images: { bsonType: "array", maxItems: 5, items: { bsonType: "string" } },
      sellerReply: {
        bsonType: "object",
        properties: { content: { bsonType: "string" }, repliedAt: { bsonType: "date" } },
      },
      createdAt: { bsonType: "date" },
    },
  },

  // Giỏ hàng: 1 document / người dùng, items nhúng bên trong
  carts: {
    bsonType: "object",
    required: ["userId", "items", "updatedAt"],
    properties: {
      userId: intType,
      items: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["productId", "shopId", "quantity"],
          properties: {
            productId: intType,
            shopId: intType,
            quantity: { bsonType: "int", minimum: 1, maximum: 999 },
            selected: { bsonType: "bool" },
            revision: { bsonType: "string", description: "UUID changes on each edit; checkout cleanup preserves later edits" },
            addedAt: { bsonType: "date" },
          },
        },
      },
      updatedAt: { bsonType: "date" },
    },
  },

  // Lịch sử sao lưu tạo từ trang Admin (topic 06)
  backup_logs: {
    bsonType: "object",
    required: ["type", "status", "startedAt"],
    properties: {
      type: { enum: ["oracle-datapump", "mongodump"] },
      status: { enum: ["RUNNING", "SUCCESS", "FAILED"] },
      file: { bsonType: "string" },
      sizeBytes: { bsonType: ["int", "long", "double"] },
      durationMs: { bsonType: ["int", "long", "double"] },
      error: { bsonType: "string" },
      by: { bsonType: "object" },
      startedAt: { bsonType: "date" },
      finishedAt: { bsonType: "date" },
    },
  },

  // Nhật ký hoạt động: ghi nhiều, schema tự do trong meta
  activity_logs: {
    bsonType: "object",
    required: ["action", "at"],
    properties: {
      userId: intType,
      action: { bsonType: "string", description: "vd VIEW_PRODUCT, SEARCH, ADD_TO_CART, BACKUP" },
      meta: { bsonType: "object" },
      at: { bsonType: "date" },
    },
  },
};

const existing = db.getCollectionNames();
for (const [name, schema] of Object.entries(schemas)) {
  const options = { validator: { $jsonSchema: schema }, validationLevel: "strict", validationAction: "error" };
  if (existing.includes(name)) {
    db.runCommand({ collMod: name, ...options });
    print(`~ cập nhật validator: ${name}`);
  } else {
    db.createCollection(name, options);
    print(`+ tạo collection: ${name}`);
  }
}

// Index nền: chỉ các ràng buộc duy nhất (tương đương UNIQUE bên Oracle)
db.product_details.createIndex({ productId: 1 }, { unique: true, name: "uq_productId" });
db.carts.createIndex({ userId: 1 }, { unique: true, name: "uq_userId" });
// Mỗi sản phẩm trong 1 đơn chỉ được đánh giá 1 lần
db.reviews.createIndex({ orderId: 1, productId: 1 }, { unique: true, name: "uq_order_product" });

print(">> 01_collections.js: xong");
