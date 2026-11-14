import * as service from "./stats.service.js";

// ---------------- Admin ----------------
export async function adminSummary(_req, res) {
  res.json(await service.adminSummary());
}

export async function adminRevenue(req, res) {
  res.json(await service.adminRevenue(req.valid.query));
}

export async function adminTopProducts(req, res) {
  res.json(await service.adminTopProducts(req.valid.query));
}

export async function adminTopShops(req, res) {
  res.json(await service.adminTopShops(req.valid.query));
}

export async function adminInactiveBuyers(req, res) {
  res.json(await service.adminInactiveBuyers(req.valid.query));
}

// ---------------- Seller ----------------
export async function shopSummary(req, res) {
  res.json(await service.shopSummary(req.user));
}

export async function shopRevenue(req, res) {
  res.json(await service.shopRevenue(req.user, req.valid.query));
}

export async function shopTopProducts(req, res) {
  res.json(await service.shopTopProducts(req.user, req.valid.query));
}
