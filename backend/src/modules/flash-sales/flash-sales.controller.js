import * as service from "./flash-sales.service.js";

export async function current(req, res) {
  res.json(await service.getCurrent(req.user));
}

export async function getOne(req, res) {
  res.json(await service.getOne(req.valid.params.id, req.user));
}

export async function buy(req, res) {
  res.status(201).json(await service.buy(req.user, req.valid.params.id, req.valid.body));
}

export async function adminList(req, res) {
  res.json(await service.adminList(req.valid.query));
}

export async function create(req, res) {
  res.status(201).json(await service.create(req.user.id, req.valid.body));
}

export async function remove(req, res) {
  await service.remove(req.user.id, req.valid.params.id);
  res.status(204).end();
}
