import { withTransaction } from '../database.js'
import { unauthorized, conflict } from '../lib/errors.js'
import { hashPassword, tokenDigest, verifyPassword } from '../auth/passwords.js'

const text=new TextEncoder()
const key=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',text.encode(value.trim().toLowerCase())))
const hex=bytes=>[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('')
export async function login(env,username,password) {
  const usernameKey=hex(await key(username||''))
  const found=await withTransaction(env,async db=>{
    const limit=await db.query('SELECT locked_until FROM auth_login_attempts WHERE username_key=$1',[usernameKey])
    if(limit.rows[0]?.locked_until && new Date(limit.rows[0].locked_until)>new Date()) return null
    const r=await db.query('SELECT id,username,full_name,role,is_active,password_hash FROM users WHERE username_normalized=$1',[String(username||'').trim().toLowerCase()]); return r.rows[0]||null
  })
  const ok=found?.is_active && await verifyPassword(String(password||''),found.password_hash)
  if(!ok){
    await withTransaction(env,db=>db.query(`INSERT INTO auth_login_attempts(username_key,failed_count,window_started_at,locked_until,updated_at)
      VALUES($1,1,now(),NULL,now()) ON CONFLICT(username_key) DO UPDATE SET
      failed_count=CASE WHEN auth_login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE auth_login_attempts.failed_count+1 END,
      window_started_at=CASE WHEN auth_login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE auth_login_attempts.window_started_at END,
      locked_until=CASE WHEN auth_login_attempts.failed_count+1>=10 THEN now()+interval '15 minutes' ELSE NULL END,updated_at=now()`,[usernameKey]))
    throw unauthorized()
  }
  return withTransaction(env,async db=>{
    const stillActive=await db.query('SELECT is_active FROM users WHERE id=$1 FOR UPDATE',[found.id]); if(!stillActive.rows[0]?.is_active) throw unauthorized()
    const token=base64url(crypto.getRandomValues(new Uint8Array(32)))
    const digest=await tokenDigest(token)
    await db.query(`INSERT INTO auth_sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '6 hours')`,[user.id,digest])
    await db.query('DELETE FROM auth_login_attempts WHERE username_key=$1',[usernameKey])
    return {token,user:{id:found.id,username:found.username,fullName:found.full_name,role:found.role}}
  })
}
function base64url(b){return btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')}
export async function logout(env,token){ return withTransaction(env,db=>db.query('UPDATE auth_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',[tokenDigest(token)])) }
export async function changePassword(env,user,currentPassword,newPassword){
  return withTransaction(env,async db=>{
    const r=await db.query('SELECT password_hash FROM users WHERE id=$1 AND is_active=true FOR UPDATE',[user.id]); if(!r.rows[0]||!await verifyPassword(currentPassword,r.rows[0].password_hash)) throw unauthorized()
    const next=await hashPassword(newPassword)
    await db.query('UPDATE users SET password_hash=$2,password_hash_scheme=$3,password_changed_at=now(),updated_at=now() WHERE id=$1',[user.id,next,'pbkdf2-sha256'])
    await db.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[user.id]); return {changed:true}
  })
}
export async function adminSetAccountActive(env,admin,userId,active){ return withTransaction(env,async db=>{const r=await db.query("UPDATE users SET is_active=$2,updated_at=now() WHERE id=$1 AND role='STAFF' RETURNING id",[userId,active]); if(!r.rows[0]) throw conflict('Staff account not found'); if(!active) await db.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',[userId]); return {id:r.rows[0].id,isActive:active} }) }
