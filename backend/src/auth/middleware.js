import { queryDatabase } from '../database.js'
import { getCookie } from 'hono/cookie'
import { forbidden, unauthorized } from '../lib/errors.js'
import { tokenDigest } from './passwords.js'

export async function requireSession(c, next) {
  const raw = getCookie(c,'zhsf_session')
  if (!raw) throw unauthorized()
  const result = await queryDatabase(c.env,
    `SELECT u.id, u.username, u.full_name, u.role, u.assigned_shift_id
       FROM auth_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at>now() AND s.revoked_at IS NULL AND u.is_active=true`,
    [await tokenDigest(raw)])
  if (!result.rows[0]) throw unauthorized()
  c.set('user', result.rows[0])
  await next()
}
export function requireRole(...roles) { return async (c,next) => { if (!roles.includes(c.get('user')?.role)) throw forbidden(); await next() } }
export async function assertReportAccess(db, user, reportId, adminAllowed=true) {
  const r = await db.query('SELECT id,user_id FROM shift_reports WHERE id=$1',[reportId])
  const row=r.rows[0]
  if (!row || (row.user_id!==user.id && !(adminAllowed && user.role==='ADMIN'))) throw forbidden()
  return row
}
