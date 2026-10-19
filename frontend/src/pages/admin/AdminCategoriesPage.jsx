// TV1 — F2 · Quản lý danh mục
// Thay toàn bộ <FeaturePage> bằng giao diện thật khi làm. Xem hướng dẫn ở frontend/README.md
import FeaturePage from "../../components/FeaturePage";

export default function AdminCategoriesPage() {
  return (
    <FeaturePage
      title="Quản lý danh mục"
      dashboard
      owner="TV1"
      feature="F2 · Quản lý danh mục"
      api={["POST /api/categories","PUT /api/categories/:id","DELETE /api/categories/:id"]}
    >
      <ul>
        <li>Cây danh mục 2 cấp (đã có GET /api/categories)</li>
        <li>Thêm/sửa/xóa; không xóa được danh mục còn sản phẩm hoặc còn danh mục con</li>
      </ul>
    </FeaturePage>
  );
}
