import { Outlet } from "react-router-dom";
import Header from "./Header";
import Footer from "./Footer";

// Layout cho người mua: header + nội dung + footer
export default function MainLayout() {
  return (
    <>
      <Header />
      <main>
        <Outlet />
      </main>
      <Footer />
    </>
  );
}
