import { HttpError } from "../../utils/http-error.js";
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

