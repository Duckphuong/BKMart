# BKMart Web (frontend)

React 18 + Vite + React Router 6. Không dùng UI framework: style viết bằng CSS thuần,
dựa trên các token trong `src/styles/global.css`, nên ai cũng đọc và sửa được.

## Chạy

```bash
npm run dev:backend    # terminal 1, API ở :4000
npm run dev:frontend   # terminal 2, http://localhost:5173
```

Vite chuyển tiếp mọi request `/api/...` sang `localhost:4000`, nên không phải cấu hình CORS.
Ở trang đăng nhập có sẵn nút điền nhanh 3 tài khoản demo (người mua, người bán, admin).

## Cấu trúc

```
src/
├─ main.jsx                 Router + ToastProvider + AuthProvider + ErrorBoundary
├─ App.jsx                  TẤT CẢ route      <- thêm trang mới ở đây
├─ api/client.js            api.get/post/put/patch/del, tự gắn token, lỗi -> ApiError
├─ auth/
│  ├─ AuthContext.jsx       useAuth(): user, login, register, logout
│  └─ RequireAuth.jsx       chặn route cần đăng nhập / cần quyền
├─ hooks/useFetch.js        gọi API GET + loading/error/reload
├─ utils/format.js          formatVND, formatDate, formatNumber, ORDER_STATUS
├─ layouts/                 MainLayout (người mua), DashboardLayout (seller/admin, có sidebar)
├─ components/              ProductCard, Pagination, Rating, Breadcrumb, States, Toast, Icon, Todo
└─ pages/
   ├─ HomePage, LoginPage, RegisterPage, CategoryPage, AccountPage   (đã xong)
   ├─ buyer/   SearchPage, ProductDetailPage (TV2) · CartPage, CheckoutPage, OrdersPage (TV3) · FlashSalePage (TV4)
   ├─ seller/  SellerProductsPage, SellerRegisterPage (TV1) · SellerOrdersPage (TV3) · SellerHomePage, SellerDashboardPage (TV4)
   └─ admin/   AdminCategoriesPage, AdminShopsPage, AdminBackupsPage (TV1) · AdminHomePage, AdminFlashSalesPage, AdminDashboardPage (TV4)
```

**Mỗi chức năng đã có sẵn 1 file trang và đã được nối route.** Hiện các trang này chỉ hiển thị khung
`<FeaturePage>` màu vàng, ghi rõ người phụ trách, các ý cần làm và API cần viết. Khi làm, bạn **thay toàn bộ
nội dung file đó**. Mỗi người chủ yếu sửa file của mình, nên ít bị conflict khi merge.

## Mẫu một trang gọi API

```jsx
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { Loading, ErrorBox, EmptyState } from "../../components/States";
import ProductCard from "../../components/ProductCard";
import Pagination from "../../components/Pagination";

export default function SearchPage() {
  const [params] = useSearchParams();
  const q = params.get("q") || "";
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useFetch(() => api.get("/products", { q, page }), [q, page]);

  return (
    <div className="container page">
      <h1>Kết quả cho “{q}”</h1>
      {loading && <Loading />}
      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && !data.items.length && <EmptyState title="Không tìm thấy sản phẩm" />}
      {data?.items.length > 0 && (
        <>
          <div className="grid-products">{data.items.map((p) => <ProductCard key={p.productId} product={p} />)}</div>
          <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
```

## Mẫu gửi form (thêm / sửa / xóa)

```jsx
const toast = useToast();
const [error, setError] = useState(null);

const submit = async (e) => {
  e.preventDefault();
  try {
    await api.post("/seller/products", form);
    toast.success("Đã thêm sản phẩm");
  } catch (err) {
    setError(err);              // err.fieldErrors.price -> hiện dưới ô "Giá"
    toast.error(err.message);   // err.dbError -> lỗi gốc ORA-xxxxx (dùng khi demo topic)
  }
};
```

`LoginPage.jsx` và `RegisterPage.jsx` là ví dụ đầy đủ: báo lỗi dưới từng ô, khóa nút khi đang gửi.

## Quy ước giao diện (để đạt tiêu chí "GUI thân thiện")

- Màn hình nào gọi API cũng phải có đủ 3 trạng thái: **đang tải** (`<Loading>` hoặc `<ProductGridSkeleton>`), **rỗng** (`<EmptyState>`) và **lỗi** (`<ErrorBox>`, có nút thử lại).
- Thao tác thành công hay thất bại đều báo bằng `toast`. Trước khi xóa phải có bước xác nhận.
  Hộp `confirm()` của trình duyệt dùng tạm được, đẹp hơn thì tự làm modal.
- Tiền luôn hiển thị qua `formatVND()`, ngày qua `formatDate()`, trạng thái đơn qua `ORDER_STATUS`.
- Màu sắc dùng biến CSS (`var(--brand)`, `var(--danger)`...), không viết mã màu trực tiếp. Class có sẵn:
  `.card .btn .btn-primary .btn-outline .btn-danger .btn-sm .input .field .field-error .table .badge-* .grid-products .row`.
- Mỗi ô nhập có `<label htmlFor>` tương ứng với `id`. Nút bấm dùng thẻ `<button>`, link dùng `<Link>`.
- Kiểm tra cả màn hình hẹp (DevTools, chế độ điện thoại ~400px).

## Thêm một trang hoàn toàn mới

1. Tạo file trong `src/pages/<nhóm>/`.
2. Import và khai báo `<Route>` trong `src/App.jsx`, đặt vào đúng nhóm quyền (public / `RequireAuth` / `roles`).
3. Nếu là trang trong Kênh người bán hoặc Admin: thêm mục vào `SELLER_MENU` / `ADMIN_MENU` trong `layouts/DashboardLayout.jsx`.
