import { Router } from "express";
import { queryOne, getPool } from "../../db/oracle.js";
import { getDb } from "../../db/mongo.js";

const router = Router();

// GET /api/health — kiểm tra nhanh 2 DB còn sống không (dùng trước khi demo)
router.get("/", async (_req, res) => {
  const result = { status: "ok", oracle: null, mongo: null };
  try {
    const r = await queryOne(`SELECT banner_full AS version, TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD"T"HH24:MI:SS TZH:TZM') AS db_time FROM v$version`);
    const pool = getPool();
    result.oracle = { up: true, version: r?.version?.split("\n")[0], dbTime: r?.dbTime, pool: { open: pool.connectionsOpen, inUse: pool.connectionsInUse, max: pool.poolMax } };
  } catch (err) {
    result.status = "degraded";
    result.oracle = { up: false, error: err.message };
  }
  try {
    const db = getDb();
    const info = await db.admin().command({ buildInfo: 1 });
    const hello = await db.admin().command({ hello: 1 });
    result.mongo = { up: true, version: info.version, replicaSet: hello.setName ?? null, isPrimary: hello.isWritablePrimary };
  } catch (err) {
    result.status = "degraded";
    result.mongo = { up: false, error: err.message };
  }
  res.status(result.status === "ok" ? 200 : 503).json(result);
});

export default router;
