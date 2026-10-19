// TV3 — F7 · Lịch sử đơn hàng & hủy đơn
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function OrdersPage() {
  return (
    <FeaturePage
      title="Đơn mua"
      owner="TV3"
      feature="F7 · Lịch sử đơn hàng & hủy đơn"
      api={["GET /api/orders?status=&from=&to=&page=","GET /api/orders/:id","POST /api/orders/:id/cancel"]}
    >
      <ul>
        <li>Tab theo trạng thái: Tất cả / Chờ xác nhận / Đang giao / Đã giao / Đã hủy (dùng ORDER_STATUS trong utils/format.js)</li>
        <li>Mỗi đơn: tên shop, các món, tổng tiền (JOIN orders - order_items - shops)</li>
        <li>Hủy đơn khi còn PENDING: đổi trạng thái + hoàn kho + hoàn voucher trong 1 transaction</li>
        <li>Đơn đã giao: nút Đánh giá -{">"} trang chi tiết sản phẩm</li>
      </ul>
    </FeaturePage>
  );
}
