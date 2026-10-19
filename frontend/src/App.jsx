// Toàn bộ route của app. Thêm trang mới: import rồi khai báo <Route> ở đúng nhóm.
import { Route, Routes } from "react-router-dom";
import MainLayout from "./layouts/MainLayout";
import DashboardLayout, { ADMIN_MENU, SELLER_MENU } from "./layouts/DashboardLayout";
import RequireAuth from "./auth/RequireAuth";

import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import CategoryPage from "./pages/CategoryPage";
import AccountPage from "./pages/AccountPage";
import NotFoundPage from "./pages/NotFoundPage";
// Người mua
import SearchPage from "./pages/buyer/SearchPage";               // TV2
import ProductDetailPage from "./pages/buyer/ProductDetailPage"; // TV2
import CartPage from "./pages/buyer/CartPage";                   // TV3
import CheckoutPage from "./pages/buyer/CheckoutPage";           // TV3
import OrdersPage from "./pages/buyer/OrdersPage";               // TV3
import FlashSalePage from "./pages/buyer/FlashSalePage";         // TV4
// Người bán
import SellerRegisterPage from "./pages/seller/SellerRegisterPage";   // TV1
import SellerHomePage from "./pages/seller/SellerHomePage";           // TV4
import SellerProductsPage from "./pages/seller/SellerProductsPage";   // TV1
import SellerProductFormPage from "./pages/seller/SellerProductFormPage"; // TV1
import SellerOrdersPage from "./pages/seller/SellerOrdersPage";       // TV3
import SellerDashboardPage from "./pages/seller/SellerDashboardPage"; // TV4
// Admin
import AdminHomePage from "./pages/admin/AdminHomePage";             // TV4
import AdminCategoriesPage from "./pages/admin/AdminCategoriesPage"; // TV1
import AdminShopsPage from "./pages/admin/AdminShopsPage";           // TV1
import AdminFlashSalesPage from "./pages/admin/AdminFlashSalesPage"; // TV4
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";   // TV4
import AdminBackupsPage from "./pages/admin/AdminBackupsPage";       // TV1

export default function App() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        {/* Ai cũng xem được */}
        <Route index element={<HomePage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="categories/:slug" element={<CategoryPage />} />
        <Route path="products/:id" element={<ProductDetailPage />} />
        <Route path="flash-sale" element={<FlashSalePage />} />

        {/* Cần đăng nhập */}
        <Route element={<RequireAuth />}>
          <Route path="account" element={<AccountPage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="orders" element={<OrdersPage />} />
        </Route>
        <Route element={<RequireAuth roles={["BUYER"]} />}>
          <Route path="seller/register" element={<SellerRegisterPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      <Route element={<RequireAuth roles={["SELLER"]} />}>
        <Route path="seller" element={<DashboardLayout title="Kênh người bán" menu={SELLER_MENU} />}>
          <Route index element={<SellerHomePage />} />
          <Route path="products" element={<SellerProductsPage />} />
          <Route path="products/new" element={<SellerProductFormPage />} />
          <Route path="products/:id/edit" element={<SellerProductFormPage />} />
          <Route path="orders" element={<SellerOrdersPage />} />
          <Route path="dashboard" element={<SellerDashboardPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth roles={["ADMIN"]} />}>
        <Route path="admin" element={<DashboardLayout title="Quản trị sàn" menu={ADMIN_MENU} />}>
          <Route index element={<AdminHomePage />} />
          <Route path="categories" element={<AdminCategoriesPage />} />
          <Route path="shops" element={<AdminShopsPage />} />
          <Route path="flash-sales" element={<AdminFlashSalesPage />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="backups" element={<AdminBackupsPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
