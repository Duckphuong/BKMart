import * as service from "./shops.service.js";

export async function openShop(req, res) {
  res.status(201).json(await service.openShop(req.user.id, req.valid.body));
}

export async function listShops(req, res) {
  res.json(await service.listShops(req.valid.query));
}

export async function setShopStatus(req, res) {
  res.json(await service.setShopStatus(req.user.id, req.valid.params.id, req.valid.body.status));
}
