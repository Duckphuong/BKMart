import * as service from "./orders.service.js";

export async function checkout(req, res) {
  const result = await service.checkout(req.user.id, req.valid.body);
  res.status(result.replayed ? 200 : 201).json(result);
}
export async function listBuyer(req, res) { res.json(await service.listBuyerOrders(req.user.id, req.valid.query)); }
export async function detail(req, res) { res.json(await service.getBuyerOrder(req.user.id, req.valid.params.id)); }
export async function cancel(req, res) { res.json(await service.cancelOrder(req.user.id, req.valid.params.id)); }
export async function listSeller(req, res) { res.json(await service.listSellerOrders(req.user.id, req.valid.query)); }
export async function setStatus(req, res) { res.json(await service.updateSellerStatus(req.user.id, req.valid.params.id, req.valid.body.status)); }
export async function vouchers(req, res) { res.json(await service.availableVouchers(req.valid.query)); }
