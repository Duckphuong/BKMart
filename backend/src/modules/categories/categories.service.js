import { HttpError } from "../../utils/http-error.js";
import { slugify } from "../../utils/slug.js";
import * as repo from "./categories.repository.js";

/** Đổi danh sách phẳng (đã có parentId) thành cây lồng nhau; danh mục cha cộng dồn số sản phẩm của con. */
function buildTree(rows) {
  const byId = new Map(rows.map((r) => [r.categoryId, { id: r.categoryId, name: r.name, slug: r.slug, productCount: r.productCount, children: [] }]));
  const roots = [];
  for (const r of rows) {
    const node = byId.get(r.categoryId);
    if (r.parentId && byId.has(r.parentId)) byId.get(r.parentId).children.push(node);
    else roots.push(node);
  }
  const sum = (n) => (n.productCount += n.children.reduce((s, c) => s + sum(c), 0));
  roots.forEach(sum);
  return roots;
}

export async function getTree() {
  return buildTree(await repo.findTree());
}

export async function getBySlug(slug) {
  const category = await repo.findBySlug(slug);
  if (!category) throw HttpError.notFound("Không tìm thấy danh mục");
  const [tree, ancestors] = await Promise.all([getTree(), repo.findAncestors(category.categoryId)]);
  const find = (nodes) => {
    for (const n of nodes) {
      if (n.id === category.categoryId) return n;
      const hit = find(n.children);
      if (hit) return hit;
    }
    return null;
  };
  return {
    ...find(tree),
    breadcrumb: ancestors.map((a) => ({ id: a.categoryId, name: a.name, slug: a.slug })),
  };
}

// ------------------------- F2: quản trị danh mục (ADMIN) -------------------------
// Quy tắc: cây tối đa 2 cấp (gốc -> lá); sản phẩm chỉ gắn vào danh mục lá.

async function checkParent(parentId, selfId) {
  if (parentId == null) return;
  if (parentId === selfId) throw HttpError.badRequest("Danh mục không thể là cha của chính nó");
  const parent = await repo.findById(parentId);
  if (!parent) throw HttpError.badRequest("Danh mục cha không tồn tại");
  if (parent.parentId != null) throw HttpError.badRequest("Chỉ hỗ trợ 2 cấp: danh mục cha phải là danh mục gốc");
}

export async function create({ name, slug, parentId }) {
  await checkParent(parentId);
  const finalSlug = slug || slugify(name);
  if (await repo.findBySlug(finalSlug)) throw HttpError.conflict(`Slug "${finalSlug}" đã tồn tại`);
  const id = await repo.insert({ name, slug: finalSlug, parentId });
  return repo.findById(id);
}

export async function update(categoryId, { name, slug, parentId }) {
  const current = await repo.findById(categoryId);
  if (!current) throw HttpError.notFound("Không tìm thấy danh mục");
  await checkParent(parentId, categoryId);
  if (parentId != null) {
    const { childCount } = await repo.countUsage(categoryId);
    if (childCount > 0) throw HttpError.badRequest("Danh mục đang có danh mục con nên không thể chuyển thành danh mục con");
  }
  const finalSlug = slug || slugify(name);
  const other = await repo.findBySlug(finalSlug);
  if (other && other.categoryId !== categoryId) throw HttpError.conflict(`Slug "${finalSlug}" đã tồn tại`);
  await repo.update(categoryId, { name, slug: finalSlug, parentId });
  return repo.findById(categoryId);
}

export async function remove(categoryId) {
  if (!(await repo.findById(categoryId))) throw HttpError.notFound("Không tìm thấy danh mục");
  // Kiểm tra trước để báo lỗi dễ hiểu. Dù bỏ bước này, FK vẫn chặn được (ORA-02292).
  const { childCount, productCount } = await repo.countUsage(categoryId);
  if (childCount || productCount)
    throw HttpError.conflict(`Không thể xóa: còn ${childCount} danh mục con và ${productCount} sản phẩm`, { childCount, productCount });
  await repo.remove(categoryId);
}
