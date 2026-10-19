// TV4 — F8 · Tạo đợt flash sale
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminFlashSalesPage() {
  return (
    <FeaturePage
      title="Quản lý flash sale"
      dashboard
      owner="TV4"
      feature="F8 · Tạo đợt flash sale"
      api={["GET /api/admin/flash-sales","POST /api/admin/flash-sales"]}
    >
      <ul>
        <li>Chọn sản phẩm, giá sale, số suất, thời gian bắt đầu/kết thúc</li>
      </ul>
    </FeaturePage>
  );
}
