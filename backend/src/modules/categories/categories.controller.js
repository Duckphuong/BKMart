import * as service from "./categories.service.js";

export async function getTree(_req, res) {
  res.json(await service.getTree());
}

export async function getBySlug(req, res) {
  res.json(await service.getBySlug(req.valid.params.slug));
}
