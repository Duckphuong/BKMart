// TV4 — F8 · Flash sale (Concurrency control)
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function FlashSalePage() {
  return (
    <FeaturePage
      title="Flash Sale"
      owner="TV4"
      feature="F8 · Flash sale (Concurrency control)"
      api={["GET /api/flash-sales/current","POST /api/flash-sales/:id/buy"]}
    >
      <ul>
        <li>Đồng hồ đếm ngược đến lúc kết thúc, thanh 'Đã bán x/y'</li>
        <li>Nút Mua ngay: mỗi người 1 suất (PK flash_sale_purchases)</li>
        <li>200 người bấm cùng lúc vẫn không bán quá số suất: dùng cách tốt nhất đã chứng minh ở topic 04</li>
        <li>Hết suất -{">"} nút chuyển 'Đã hết'</li>
      </ul>
    </FeaturePage>
  );
}
