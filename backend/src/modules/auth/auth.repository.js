// Repository: CHỈ chứa câu lệnh truy cập DB, không chứa logic nghiệp vụ.
import { query, queryOne, oracledb } from "../../db/oracle.js";

const USER_COLUMNS = `
  u.user_id, u.email, u.password_hash, u.full_name, u.phone, u.role, u.status, u.created_at,
  s.shop_id, s.name AS shop_name`;

export function findByEmail(email) {
  return queryOne(
    `SELECT ${USER_COLUMNS}
     FROM users u LEFT JOIN shops s ON s.owner_id = u.user_id
     WHERE u.email = :email`,
    { email }
  );
}

export function findById(userId) {
  return queryOne(
    `SELECT ${USER_COLUMNS}
     FROM users u LEFT JOIN shops s ON s.owner_id = u.user_id
     WHERE u.user_id = :userId`,
    { userId }
  );
}

/** Thêm user mới, trả về user_id do IDENTITY sinh ra (RETURNING ... INTO). */
export async function insertUser({ email, passwordHash, fullName, phone }) {
  const r = await query(
    `INSERT INTO users (email, password_hash, full_name, phone, role)
     VALUES (:email, :passwordHash, :fullName, :phone, 'BUYER')
     RETURNING user_id INTO :id`,
    { email, passwordHash, fullName, phone: phone ?? null, id: { dir: oracledb.BIND_OUT, type: oracledb.NUMBER } },
    { raw: true }
  );
  return r.outBinds.id[0];
}
