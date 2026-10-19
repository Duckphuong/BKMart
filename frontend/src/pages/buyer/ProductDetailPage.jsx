// TV2 — F4 · Chi tiết sản phẩm & đánh giá
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function ProductDetailPage() {
  return (
    <FeaturePage
      title="Chi tiết sản phẩm"
      owner="TV2"
      feature="F4 · Chi tiết sản phẩm & đánh giá"
      api={["GET /api/products/:id","GET /api/products/:id/reviews?rating=&page=","POST /api/products/:id/reviews"]}
    >
      <ul>
        <li>Ảnh, tên, giá, tồn kho, đã bán (Oracle PRODUCTS) + mô tả, thuộc tính, biến thể (Mongo product_details)</li>
        <li>Thông tin shop (JOIN SHOPS)</li>
        <li>Chọn biến thể + số lượng, nút Thêm vào giỏ (gọi API giỏ hàng của TV3)</li>
        <li>Điểm trung bình + phân bố 1-5 sao ($group trên reviews), danh sách review lọc theo số sao</li>
        <li>Chỉ người đã mua (đơn DELIVERED) mới được viết đánh giá</li>
      </ul>
    </FeaturePage>
  );
}
