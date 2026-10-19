import * as service from "./admin-storage.service.js";

export async function overview(_req, res) {
  res.json(await service.storageOverview());
}

export async function listBackups(_req, res) {
  res.json(await service.listBackups());
}

export async function startBackup(req, res) {
  res.status(202).json(await service.startBackup(req.user, req.valid.body.type));
}

export async function flashback(req, res) {
  res.json(await service.flashback(req.valid.query.table, req.valid.query.minutesAgo));
}
