// TV4 — F9 · Số liệu nhanh của shop
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SellerHomePage() {
  return (
    <FeaturePage
      title="Tổng quan Kênh người bán"
      dashboard
      owner="TV4"
      feature="F9 · Số liệu nhanh của shop"
      api={["GET /api/stats/shop/summary"]}
    >
      <ul>
        <li>Thẻ số liệu: đơn chờ xác nhận, doanh thu tháng này, sản phẩm sắp hết hàng</li>
        <li>Có thể dùng lại dữ liệu từ trang Doanh thu</li>
      </ul>
    </FeaturePage>
  );
}
