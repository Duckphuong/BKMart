import * as service from "./categories.service.js";

export async function getTree(_req, res) {
  res.json(await service.getTree());
}

export async function getBySlug(req, res) {
  res.json(await service.getBySlug(req.valid.params.slug));
}

export async function create(req, res) {
  res.status(201).json(await service.create(req.valid.body));
}

export async function update(req, res) {
  res.json(await service.update(req.valid.params.id, req.valid.body));
}

export async function remove(req, res) {
  await service.remove(req.valid.params.id);
  res.status(204).end();
}
