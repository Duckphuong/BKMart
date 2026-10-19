// TV3 — F5 · Giỏ hàng
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function CartPage() {
  return (
    <FeaturePage
      title="Giỏ hàng"
      owner="TV3"
      feature="F5 · Giỏ hàng"
      api={["GET /api/cart","POST /api/cart/items","PATCH /api/cart/items/:productId","DELETE /api/cart/items/:productId"]}
    >
      <ul>
        <li>Nhóm sản phẩm theo shop (giống Shopee), checkbox chọn món để mua</li>
        <li>Tăng/giảm số lượng, không vượt tồn kho; xóa món</li>
        <li>Tổng tiền các món đã chọn, nút Mua hàng -{">"} /checkout</li>
        <li>Hiện số món ở icon giỏ trên Header (.cart-count)</li>
      </ul>
    </FeaturePage>
  );
}
