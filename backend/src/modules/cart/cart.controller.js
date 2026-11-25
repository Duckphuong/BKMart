import * as service from "./cart.service.js";

export async function getCart(req, res) {
  res.json(await service.getCart(req.user.id));
}

export async function addItem(req, res) {
  const { cart, created } = await service.addItem(req.user.id, req.valid.body);
  res.status(created ? 201 : 200).json(cart);
}

export async function updateItem(req, res) {
  res.json(await service.updateItem(req.user.id, req.valid.params.productId, req.valid.body));
}

export async function removeItem(req, res) {
  await service.removeItem(req.user.id, req.valid.params.productId);
  res.status(204).end();
}
