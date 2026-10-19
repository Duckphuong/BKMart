import * as service from "./seller-products.service.js";

export async function list(req, res) {
  res.json(await service.list(req.user.shopId, req.valid.query));
}

export async function getOne(req, res) {
  res.json(await service.getOne(req.user.shopId, req.valid.params.id));
}

export async function create(req, res) {
  res.status(201).json(await service.create(req.user, req.valid.body));
}

export async function update(req, res) {
  res.json(await service.update(req.user, req.valid.params.id, req.valid.body));
}

export async function setStatus(req, res) {
  res.json(await service.setStatus(req.user, req.valid.params.id, req.valid.body.status));
}

export async function remove(req, res) {
  await service.remove(req.user, req.valid.params.id);
  res.status(204).end();
}

export async function suggestions(req, res) {
  res.json(await service.suggestions(req.valid.query.categoryId));
}
