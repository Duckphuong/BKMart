import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { useFetch } from "../hooks/useFetch";
import { Loading, ErrorBox } from "../components/States";
import Breadcrumb from "../components/Breadcrumb";
import Todo from "../components/Todo";

export default function CategoryPage() {
  const { slug } = useParams();
  const { data: cat, loading, error, reload } = useFetch(() => api.get(`/categories/${slug}`), [slug]);

  if (loading) return <div className="container page"><Loading /></div>;
  if (error) return <div className="container page"><ErrorBox error={error} onRetry={reload} /></div>;

  return (
    <div className="container page">
      <Breadcrumb items={[{ label: "Trang chủ", to: "/" }, ...cat.breadcrumb.map((b, i, arr) => (i === arr.length - 1 ? { label: b.name } : { label: b.name, to: `/categories/${b.slug}` }))]} />
      <div className="row" style={{ alignItems: "baseline" }}>
        <h1 style={{ fontSize: 22 }}>{cat.name}</h1>
        <span className="muted">{cat.productCount} sản phẩm đang bán</span>
      </div>
      {cat.children.length > 0 && (
        <div className="row">
          {cat.children.map((c) => (
            <Link key={c.id} to={`/categories/${c.slug}`} className="btn btn-sm">{c.name} ({c.productCount})</Link>
          ))}
        </div>
      )}
      <Todo owner="TV2" feature="F3 · Sản phẩm theo danh mục" api={[`GET /api/products?categoryId=${cat.id}&page=1`]}>
        Dùng lại bộ lọc và lưới sản phẩm của trang Tìm kiếm, cố định <code>categoryId = {cat.id}</code>.
        Danh mục cha thì lấy sản phẩm của mọi danh mục con.
      </Todo>
    </div>
  );
}
