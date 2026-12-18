import { pool } from './db.js';

// Writes an audit trail row. Never pass secrets or contact data in meta.
export async function audit(target, { actor, action, targetType, targetId, result = 'success', meta = null }) {
  const db = target || pool;
  const safeMeta = meta ? String(meta).slice(0, 250) : null;
  await db.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, result, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
    [actor?.id || null, actor?.role || null, action, targetType, String(targetId ?? ''), result, safeMeta]
  );
}
