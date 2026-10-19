// TV3 — F6 · Đặt hàng (Transaction)
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function CheckoutPage() {
  return (
    <FeaturePage
      title="Thanh toán"
      owner="TV3"
      feature="F6 · Đặt hàng (Transaction)"
      api={["POST /api/orders/checkout","GET /api/vouchers/available?shopId="]}
    >
      <ul>
        <li>Thông tin nhận hàng, chọn voucher, phương thức thanh toán (COD/BANK/EWALLET)</li>
        <li>Mỗi shop thành 1 đơn; tạo đơn + trừ kho + ghi payment trong 1 TRANSACTION</li>
        <li>Hết hàng giữa chừng -{">"} ROLLBACK toàn bộ, báo lỗi rõ món nào hết</li>
        <li>Thành công -{">"} xóa món đã mua khỏi giỏ, chuyển tới /orders</li>
      </ul>
    </FeaturePage>
  );
}
