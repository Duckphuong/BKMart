// TV1 — F2 · Mở shop
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function SellerRegisterPage() {
  return (
    <FeaturePage
      title="Đăng ký bán hàng"
      owner="TV1"
      feature="F2 · Mở shop"
      api={["POST /api/shops"]}
    >
      <ul>
        <li>Người mua nhập tên shop, mô tả, địa chỉ -{">"} tạo SHOPS + đổi role thành SELLER (1 transaction)</li>
        <li>Tên shop là UNIQUE: báo lỗi rõ khi trùng</li>
        <li>Trả về token mới (role đã đổi) -{">"} dùng applySession() trong AuthContext</li>
      </ul>
    </FeaturePage>
  );
}
