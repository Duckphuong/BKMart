// Regenerate with: node docs/api/build-collection.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const bearer = (name = "token") => ({ type: "bearer", bearer: [{ key: "token", value: `{{${name}}}`, type: "string" }] });
const test = (lines) => ({ listen: "test", script: { type: "text/javascript", exec: lines } });
const pre = (lines) => ({ listen: "prerequest", script: { type: "text/javascript", exec: lines } });
function request(name, method, endpoint, { body, role, status = [200], after = [], before = [], description = "" } = {}) {
  const rawBody = body === undefined ? undefined : JSON.stringify(body, null, 2).replace(/"(\{\{(?:categoryId|crudProductId|productId|orderId|deliveredOrderId|cancelOrderId|sellerShopId|demoCategoryId)\}\})"/g, "$1");
  return {
    name,
    request: {
      method,
      ...(role === "public" ? { auth: { type: "noauth" } } : role ? { auth: bearer(role) } : {}),
      header: body === undefined ? [] : [{ key: "Content-Type", value: "application/json" }],
      url: { raw: `{{baseUrl}}${endpoint}`, host: ["{{baseUrl}}"], path: endpoint.split("?")[0].slice(1).split("/"), ...(endpoint.includes("?") ? { query: [...new URLSearchParams(endpoint.split("?")[1])].map(([key, value]) => ({ key, value })) } : {}) },
      ...(rawBody === undefined ? {} : { body: { mode: "raw", raw: rawBody, options: { raw: { language: "json" } } } }),
      description,
    },
    event: [
      ...(before.length ? [pre(before)] : []),
      test([`pm.test("HTTP ${status.join("/")}", () => pm.expect(pm.response.code).to.be.oneOf(${JSON.stringify(status)}));`, ...after]),
    ],
    response: [],
  };
}
const save = (variable, expression) => `if (pm.response.code < 300) pm.collectionVariables.set("${variable}", ${expression});`;
const login = (name, email, tokenVariable) => request(name, "POST", "/auth/login", {
  role: "public", body: { email, password: "{{password}}" }, after: [save(tokenVariable, "pm.response.json().token")],
});
const product = { name: "Sản phẩm Postman {{runId}}", categoryId: "{{categoryId}}", price: 125000, stock: 10,
  description: "Dữ liệu demo được tạo bởi Postman collection", attributes: { cpu: "Intel Core i5", ram: "16GB" },
  images: ["https://picsum.photos/seed/bkmart-postman/800/800"], variants: [], tags: ["postman"] };
const checkoutBody = { requestId: "{{checkoutRequestId}}", productIds: ["{{productId}}"], receiverName: "Người nhận Postman", receiverPhone: "0901234567",
  shippingAddress: "268 Lý Thường Kiệt, TP.HCM", paymentMethod: "COD", note: "Đơn kiểm tra API" };
const folders = [
  { name: "00 · Health & phiên đăng nhập", item: [
    request("Health / bắt đầu lượt chạy mới", "GET", "/health", { role: "public", before: [
      'pm.collectionVariables.set("runId", Date.now() + "-" + Math.floor(Math.random()*100000));',
    ], after: ['pm.test("Oracle + Mongo đang hoạt động", () => { const b=pm.response.json(); pm.expect(b.oracle.up).to.eql(true); pm.expect(b.mongo.up).to.eql(true); });'] }),
    login("Đăng nhập buyer seed (ví dụ dùng {{token}})", "{{buyerEmail}}", "token"),
    request("Tài khoản hiện tại", "GET", "/auth/me"),
    login("Đăng nhập admin", "{{adminEmail}}", "adminToken"),
    login("Đăng nhập seller seed", "{{sellerEmail}}", "seedSellerToken"),
    request("Đăng ký buyer demo riêng", "POST", "/auth/register", { role: "public", status: [201], body: {
      email: "postman-buyer-{{runId}}@test.vn", password: "{{password}}", fullName: "Buyer Postman", phone: "0901234567",
    }, after: [save("token", "pm.response.json().token"), save("buyerId", "pm.response.json().user.id")] }),
    request("Đăng ký chủ shop demo riêng", "POST", "/auth/register", { role: "public", status: [201], body: {
      email: "postman-shop-{{runId}}@test.vn", password: "{{password}}", fullName: "Chủ shop Postman", phone: "0901234567",
    }, after: [save("shopOwnerToken", "pm.response.json().token")] }),
    request("Mở shop / nhận token SELLER mới", "POST", "/shops", { role: "shopOwnerToken", status: [201], body: {
      name: "Shop Postman {{runId}}", description: "Shop demo API", address: "TP.HCM",
    }, after: [save("sellerToken", "pm.response.json().token"), save("sellerShopId", "pm.response.json().user.shop.id")] }),
  ] },
  { name: "01 · Danh mục (public + ADMIN)", item: [
    request("Cây danh mục", "GET", "/categories", { role: "public" }),
    request("Danh mục laptop / lấy categoryId cho sản phẩm", "GET", "/categories/laptop", { role: "public", after: [save("categoryId", "pm.response.json().id")] }),
    request("Thêm danh mục demo", "POST", "/categories", { role: "adminToken", status: [201], body: { name: "Postman {{runId}}", slug: "postman-{{runId}}" }, after: [save("demoCategoryId", "pm.response.json().categoryId")] }),
    request("Sửa danh mục demo", "PUT", "/categories/{{demoCategoryId}}", { role: "adminToken", body: { name: "Danh mục Postman đã sửa", slug: "postman-updated-{{runId}}" } }),
    request("Xóa danh mục demo chưa có sản phẩm", "DELETE", "/categories/{{demoCategoryId}}", { role: "adminToken", status: [204] }),
  ] },
  { name: "02 · Sản phẩm của seller (Oracle + Mongo)", item: [
    request("Thêm sản phẩm CRUD riêng", "POST", "/seller/products", { role: "sellerToken", status: [201], body: product, after: [save("crudProductId", "pm.response.json().productId")] }),
    request("Danh sách sản phẩm + summary", "GET", "/seller/products?sort=bestSelling&page=1&pageSize=20", { role: "sellerToken" }),
    request("Gợi ý thuộc tính từ Mongo", "GET", "/seller/products/attribute-suggestions?categoryId={{categoryId}}", { role: "sellerToken" }),
    request("Chi tiết sản phẩm của shop", "GET", "/seller/products/{{crudProductId}}", { role: "sellerToken" }),
    request("Sửa sản phẩm Oracle + Mongo", "PUT", "/seller/products/{{crudProductId}}", { role: "sellerToken", body: { ...product, price: 115000, attributes: { cpu: "AMD Ryzen 7", ram: "32GB" } } }),
    request("Ẩn sản phẩm CRUD", "PATCH", "/seller/products/{{crudProductId}}/status", { role: "sellerToken", body: { status: "HIDDEN" } }),
    request("Xóa sản phẩm CRUD (chưa có đơn)", "DELETE", "/seller/products/{{crudProductId}}", { role: "sellerToken", status: [204] }),
    request("Thêm sản phẩm để chạy luồng mua", "POST", "/seller/products", { role: "sellerToken", status: [201], body: { ...product, name: "Sản phẩm checkout {{runId}}" }, after: [save("productId", "pm.response.json().productId")] }),
  ] },
  { name: "03 · Tìm kiếm, chi tiết và review", item: [
    request("Tìm/lọc sản phẩm theo shop + tồn kho", "GET", "/products?shopId={{sellerShopId}}&inStock=1&sort=priceAsc&page=1&pageSize=20", { role: "public" }),
    request("Chi tiết sản phẩm + schema Mongo + điều kiện review", "GET", "/products/{{productId}}"),
    request("Danh sách đánh giá và phân bố sao", "GET", "/products/{{productId}}/reviews?page=1&pageSize=5", { role: "public" }),
    request("Review khi chưa mua -> 403", "POST", "/products/{{productId}}/reviews", { status: [403], body: { rating: 5, comment: "Chưa mua nên phải bị chặn", images: [] } }),
  ] },
  { name: "04 · Admin quản lý shop", item: [
    request("Danh sách shop theo doanh thu", "GET", "/admin/shops?sort=revenue&page=1&pageSize=20", { role: "adminToken" }),
    request("Khóa shop demo", "PATCH", "/admin/shops/{{sellerShopId}}/status", { role: "adminToken", body: { status: "LOCKED" } }),
    request("Mở lại shop demo trước checkout", "PATCH", "/admin/shops/{{sellerShopId}}/status", { role: "adminToken", body: { status: "ACTIVE" } }),
  ] },
  { name: "05 · Giỏ hàng (một document / người)", item: [
    request("Xem giỏ theo shop", "GET", "/cart"),
    request("Thêm món bằng $push hoặc tăng lượng", "POST", "/cart/items", { status: [200, 201], body: { productId: "{{productId}}", quantity: 2 } }),
    request("Sửa số lượng + chọn món ($set, arrayFilters)", "PATCH", "/cart/items/{{productId}}", { body: { quantity: 1, selected: true } }),
    request("Bỏ món ($pull)", "DELETE", "/cart/items/{{productId}}", { status: [204] }),
    request("Thêm lại để checkout", "POST", "/cart/items", { status: [200, 201], body: { productId: "{{productId}}", quantity: 1 } }),
  ] },
  { name: "06 · Checkout, đơn mua, xử lý đơn", item: [
    request("Voucher khả dụng cho shop/tổng tiền", "GET", "/vouchers/available?shopId={{sellerShopId}}&subtotal=125000", { description: "Voucher toàn sàn và voucher đúng shop, trong thời hạn, còn lượt, đạt giá trị tối thiểu. Shop demo mới có thể không có voucher. Khi áp dụng, thêm vouchers: [{shopId: <id>, code: <mã>}] vào checkout." }),
    request("Checkout / mỗi shop một đơn", "POST", "/orders/checkout", { status: [201], body: checkoutBody,
      before: ['pm.collectionVariables.set("checkoutRequestId", pm.variables.replaceIn("{{$guid}}"));'],
      after: [save("orderId", "pm.response.json().orders[0].orderId"), save("deliveredOrderId", "pm.response.json().orders[0].orderId")],
      description: "requestId là UUID giữ nguyên khi retry cùng nội dung. Giá/tồn kho được đọc lại từ Oracle; phí giao hàng demo bằng 0. Thêm nhiều productIds thuộc nhiều shop để tạo nhiều đơn trong một transaction. BANK/EWALLET chỉ lưu ý định thanh toán, chưa có cổng thanh toán." }),
    request("Retry cùng requestId / không tạo đơn mới", "POST", "/orders/checkout", { status: [200, 201], body: checkoutBody,
      after: ['pm.test("Trả lại cùng orderId", () => pm.expect(pm.response.json().orders[0].orderId).to.eql(Number(pm.collectionVariables.get("orderId"))));'] }),
    request("Danh sách đơn mua + lọc/phân trang", "GET", "/orders?status=PENDING&from=2020-01-01&to=2099-12-31&page=1&pageSize=20"),
    request("Chi tiết đơn mua", "GET", "/orders/{{orderId}}"),
    request("Seller thấy đơn của shop", "GET", "/seller/orders?status=PENDING&page=1&pageSize=20", { role: "sellerToken" }),
    ...["CONFIRMED", "SHIPPING", "DELIVERED"].map((status) => request(`Seller chuyển ${status}`, "PATCH", "/seller/orders/{{orderId}}/status", { role: "sellerToken", body: { status } })),
    request("Review đơn DELIVERED", "POST", "/products/{{productId}}/reviews", { status: [201], body: { rating: 5, comment: "Luồng mua Postman hoàn thành, sản phẩm đúng mô tả", images: [], orderId: "{{deliveredOrderId}}" } }),
    request("Thêm món cho kịch bản hủy", "POST", "/cart/items", { status: [200, 201], body: { productId: "{{productId}}", quantity: 1 } }),
    request("Checkout đơn để hủy", "POST", "/orders/checkout", { status: [201], body: { ...checkoutBody, note: "Đơn demo hủy" },
      before: ['pm.collectionVariables.set("checkoutRequestId", pm.variables.replaceIn("{{$guid}}"));'], after: [save("cancelOrderId", "pm.response.json().orders[0].orderId")] }),
    request("Hủy PENDING / hoàn kho + voucher trong transaction", "POST", "/orders/{{cancelOrderId}}/cancel", { body: {}, after: ['pm.test("Đã hủy", () => pm.expect(pm.response.json().status).to.eql("CANCELLED"));'] }),
    request("Đơn đã hủy trong lịch sử", "GET", "/orders?status=CANCELLED&page=1&pageSize=20"),
    request("Ẩn sản phẩm demo sau khi chạy (giữ lịch sử đơn)", "PATCH", "/seller/products/{{productId}}/status", { role: "sellerToken", body: { status: "HIDDEN" }, description: "Không thể xóa sản phẩm đã có đơn theo ràng buộc nghiệp vụ. Giữ tài khoản, shop, đơn và review demo để kiểm tra; sản phẩm được ẩn." }),
  ] },
  { name: "07 · Admin lưu trữ và sao lưu", item: [
    request("Thống kê bảng/collection", "GET", "/admin/storage", { role: "adminToken" }),
    request("Lịch sử backup", "GET", "/admin/storage/backups", { role: "adminToken" }),
    request("Flashback ORDERS", "GET", "/admin/storage/flashback?table=ORDERS&minutesAgo=1", { role: "adminToken", status: [200, 400], description: "400 hợp lệ khi bảng mới tạo hoặc UNDO chưa có dữ liệu ở thời điểm yêu cầu; kiểm tra error.message để phân biệt. Không coi 400 là bằng chứng Flashback thành công." }),
    request("Tạo mongodump chạy nền (opt-in runBackup=true)", "POST", "/admin/storage/backups", { role: "adminToken", status: [202, 409], body: { type: "mongodump" },
      before: ['if (String(pm.variables.get("runBackup")).toLowerCase() !== "true") { console.info("SKIPPED backup: set runBackup=true only when the configured Docker container is intended for this backup."); pm.execution.skipRequest(); }'],
      description: "Mặc định runBackup=false nên request được bỏ qua trước khi gửi. Có tác dụng thật nếu bật: tạo file backup trong container hardcoded của module admin-storage (bkmart-mongo), có thể khác DB đang dùng bởi API. Chỉ đặt runBackup=true khi đã xác nhận đúng container. 202 chỉ xác nhận đã lên lịch; xem GET /backups đến SUCCESS/FAILED. 409 khi đã có tác vụ cùng loại đang chạy. Đổi type thành oracle-datapump để dùng Oracle Data Pump." }),
  ] },
];

const collection = {
  info: { name: "BKMart · Toàn bộ API + luồng F5/F6/F7", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    description: "Chạy Collection Runner từ đầu với DB đã schema/migrate + seed và backend đang bật. Các tài khoản seed mặc định dùng mật khẩu 123456; có thể đổi biến tương ứng. Collection tạo buyer/shop/sản phẩm demo riêng, giao một đơn, hủy một đơn và viết review; các dữ liệu demo được giữ để đối chiếu. Có 52 request định nghĩa; mặc định 51 request được gửi và backup POST được skip vì runBackup=false. Chỉ bật runBackup=true khi đã xác nhận đúng container backup (module admin dùng tên container cố định). {{token}} là buyer demo sau phần đăng ký; adminToken/sellerToken dùng quyền riêng. Đừng chạy trên dữ liệu production. Smoke test có kiểm tra rollback, 2 shop, voucher và tranh chấp tồn kho; collection này minh họa mọi endpoint đã đăng ký." },
  auth: bearer(),
  variable: Object.entries({ baseUrl: "http://localhost:4000/api", token: "", adminToken: "", sellerToken: "", seedSellerToken: "", shopOwnerToken: "", buyerEmail: "buyer1@bkmart.vn", sellerEmail: "seller1@bkmart.vn", adminEmail: "admin@bkmart.vn", password: "123456", runBackup: "false", runId: "", categoryId: "", productId: "", crudProductId: "", sellerShopId: "", demoCategoryId: "", checkoutRequestId: "", orderId: "", deliveredOrderId: "", cancelOrderId: "", buyerId: "" }).map(([key, value]) => ({ key, value, type: "string" })),
  item: folders,
};
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "BKMart.postman_collection.json"), JSON.stringify(collection, null, 2) + "\n", "utf8");
console.log(`Wrote ${folders.reduce((n, f) => n + f.item.length, 0)} requests in ${folders.length} folders.`);
