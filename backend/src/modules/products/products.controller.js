import * as service from "./products.service.js";

export async function search(req, res) {
  res.json(await service.search(req.valid.query, req.user));
}

export async function getOne(req, res) {
  res.json(await service.getOne(req.valid.params.id, req.user));
}

export async function listReviews(req, res) {
  res.json(await service.listReviews(req.valid.params.id, req.valid.query));
}

export async function createReview(req, res) {
  res.status(201).json(await service.createReview(req.user, req.valid.params.id, req.valid.body));
}
