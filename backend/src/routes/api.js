import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { requireRole, requireSession } from '../auth/middleware.js'
import { queryDatabase, withTransaction } from '../database.js'
import { AppError } from '../lib/errors.js'
import { dateOnly, objectBody, requiredString, uuid } from '../lib/validation.js'
import { login, logout, changePassword, adminSetAccountActive } from '../services/auth.js'
import { archiveDraft, autosaveApprovedEdit, decideEdit, finalizeApprovedEdit, getDrafts, requestEdit, saveDraft, submitReport } from '../services/report-workflows.js'
import { writeAudit } from '../services/audit.js'

export function createApi() {
 const api=new Hono()
 api.onError((error,c)=>{ if(error instanceof AppError) return c.json({success:false,error:{code:error.code,message:error.message}},error.status); return c.json({success:false,error:{code:'INTERNAL_ERROR',message:'The request could not be completed'}},500) })
 api.get('/health',async c=>{try{const r=await queryDatabase(c.env,'SELECT current_database() AS database,current_user AS user,NOW() AS now');return c.json({success:true,database:r.rows[0]})}catch{return c.json({success:false,error:{code:'DATABASE_UNAVAILABLE',message:'Database connection failed'}},503)}})
 api.post('/auth/login',async c=>{const b=objectBody(await c.req.json());const data=await login(c.env,requiredString(b.username,'Username',100),requiredString(b.password,'Password',256));setCookie(c,'zhsf_session',data.token,{httpOnly:true,secure:new URL(c.req.url).protocol==='https:',sameSite:'Strict',path:'/',maxAge:21600});return c.json({success:true,data:{user:data.user}})})
 api.use('/auth/*',async(c,next)=>{if(c.req.path==='/auth/login')return next();return requireSession(c,next)})
 api.post('/auth/logout',async c=>{await logout(c.env,getCookie(c,'zhsf_session'));deleteCookie(c,'zhsf_session',{path:'/'});return c.json({success:true})})
 api.post('/auth/password',async c=>{const b=objectBody(await c.req.json());await changePassword(c.env,c.get('user'),requiredString(b.currentPassword,'Current password',256),requiredString(b.newPassword,'New password',256));return c.json({success:true})})
 api.get('/auth/me',async c=>c.json({success:true,data:{user:c.get('user')}}))
 api.use('/drafts',requireSession); api.use('/drafts/*',requireSession)
 api.get('/drafts',async c=>c.json({success:true,data:await getDrafts(c.env,c.get('user'))}))
 api.post('/drafts',requireRole('STAFF'),async c=>{const b=objectBody(await c.req.json());b.reportDate=dateOnly(b.reportDate);return c.json({success:true,data:await saveDraft(c.env,c.get('user'),b)})})
 api.put('/drafts/:id',requireRole('STAFF'),async c=>{const b=objectBody(await c.req.json());return c.json({success:true,data:await saveDraft(c.env,c.get('user'),b,uuid(c.req.param('id')))})})
 api.post('/drafts/:id/archive',async c=>c.json({success:true,data:await archiveDraft(c.env,c.get('user'),uuid(c.req.param('id')))}))
 api.post('/drafts/:id/submit',requireRole('STAFF'),async c=>c.json({success:true,data:await submitReport(c.env,c.get('user'),uuid(c.req.param('id')))}))
 api.get('/reports',requireSession,async c=>{const u=c.get('user');const r=await queryDatabase(c.env,`SELECT id,report_date,status,submission_at,shift_id FROM shift_reports WHERE ($1='ADMIN' OR user_id=$2) ORDER BY report_date DESC`,[u.role,u.id]);return c.json({success:true,data:r.rows})})
 api.post('/reports/:id/edit-requests',requireSession,requireRole('STAFF'),async c=>{const b=objectBody(await c.req.json());return c.json({success:true,data:await requestEdit(c.env,c.get('user'),uuid(c.req.param('id')),requiredString(b.reason,'Reason',2000))},201)})
 api.get('/admin/edit-requests',requireSession,requireRole('ADMIN'),async c=>{const r=await queryDatabase(c.env,"SELECT * FROM report_edit_requests WHERE status='pending' ORDER BY requested_at");return c.json({success:true,data:r.rows})})
 api.post('/admin/edit-requests/:id/decision',requireSession,requireRole('ADMIN'),async c=>{const b=objectBody(await c.req.json());return c.json({success:true,data:await decideEdit(c.env,c.get('user'),uuid(c.req.param('id')),b.approve===true,b.reason||null,60)})})
 api.put('/edit-requests/:id/draft',requireRole('STAFF'),async c=>c.json({success:true,data:await autosaveApprovedEdit(c.env,c.get('user'),uuid(c.req.param('id')),objectBody(await c.req.json()))}))
 api.post('/edit-requests/:id/submit',requireRole('STAFF'),async c=>c.json({success:true,data:await finalizeApprovedEdit(c.env,c.get('user'),uuid(c.req.param('id')))}))
 api.patch('/admin/users/:id/active',requireSession,requireRole('ADMIN'),async c=>{const b=objectBody(await c.req.json());if(typeof b.active!=='boolean')throw new AppError(400,'BAD_REQUEST','Active must be a boolean');return c.json({success:true,data:await adminSetAccountActive(c.env,c.get('user'),uuid(c.req.param('id')),b.active)})})
 api.get('/reports/daily/:date',requireSession,async c=>{const date=dateOnly(c.req.param('date'));const u=c.get('user');const r=await queryDatabase(c.env,`SELECT r.id,r.user_id,r.shift_id,r.report_date,s.total_incoming_calls,s.total_handled_calls,s.total_missed_calls,s.total_disconnected_calls,s.total_callbacks,s.total_fully_resolved_calls,s.average_response_time FROM shift_reports r LEFT JOIN call_statistics s ON s.shift_report_id=r.id WHERE r.report_date=$1 AND r.status='submitted' AND ($2='ADMIN' OR r.user_id=$3) ORDER BY r.shift_id`,[date,u.role,u.id]);return c.json({success:true,data:r.rows})})
 api.get('/reports/period',requireSession,async c=>{const start=dateOnly(c.req.query('start'));const end=dateOnly(c.req.query('end'));const days=(Date.parse(end)-Date.parse(start))/86400000+1;if(days<1||days>7)throw new AppError(400,'INVALID_PERIOD','Select a date range of 1 to 7 days');const u=c.get('user');const r=await queryDatabase(c.env,`SELECT report_date,sum(total_incoming_calls) AS total_incoming_calls,sum(total_handled_calls) AS total_handled_calls,sum(total_missed_calls) AS total_missed_calls FROM shift_reports r LEFT JOIN call_statistics s ON s.shift_report_id=r.id WHERE report_date BETWEEN $1 AND $2 AND status='submitted' AND ($3='ADMIN' OR user_id=$4) GROUP BY report_date ORDER BY report_date`,[start,end,u.role,u.id]);return c.json({success:true,data:r.rows})})
 api.post('/admin/users/:id/audit-test',requireSession,requireRole('ADMIN'),async c=>withTransaction(c.env,async db=>{await writeAudit(db,c.get('user').id,'ADMIN_ACTION','Account administration','user',uuid(c.req.param('id')));return c.json({success:true})}))
 return api
}
