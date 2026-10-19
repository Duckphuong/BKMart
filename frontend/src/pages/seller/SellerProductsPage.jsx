// TV1 — F1 · Quản lý sản phẩm
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SellerProductsPage() {
  return (
    <FeaturePage
      title="Sản phẩm của tôi"
      dashboard
      owner="TV1"
      feature="F1 · Quản lý sản phẩm"
      api={["GET /api/seller/products?status=&q=&page=","POST /api/seller/products","PUT /api/seller/products/:id","PATCH /api/seller/products/:id/status","DELETE /api/seller/products/:id"]}
    >
      <ul>
        <li>Bảng sản phẩm của shop (lọc theo trạng thái, tìm theo tên)</li>
        <li>Form thêm/sửa: phần cốt lõi lưu Oracle, thuộc tính theo ngành hàng + biến thể lưu Mongo</li>
        <li>Ẩn/hiện sản phẩm; chỉ xóa được khi chưa có đơn hàng (FK ORDER_ITEMS)</li>
      </ul>
    </FeaturePage>
  );
}
