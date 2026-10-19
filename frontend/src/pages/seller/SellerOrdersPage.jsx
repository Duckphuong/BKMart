// TV3 — F7 · Người bán xử lý đơn
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SellerOrdersPage() {
  return (
    <FeaturePage
      title="Đơn hàng của shop"
      dashboard
      owner="TV3"
      feature="F7 · Người bán xử lý đơn"
      api={["GET /api/seller/orders?status=&page=","PATCH /api/seller/orders/:id/status"]}
    >
      <ul>
        <li>Danh sách đơn của shop theo trạng thái</li>
        <li>Chuyển trạng thái hợp lệ: PENDING -{">"} CONFIRMED -{">"} SHIPPING -{">"} DELIVERED</li>
      </ul>
    </FeaturePage>
  );
}
