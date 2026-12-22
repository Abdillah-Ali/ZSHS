import { withTransaction } from '../database.js'
import { conflict, forbidden, notFound } from '../lib/errors.js'
import { writeAudit } from './audit.js'

async function claimDate(db,userId,reportDate) {
  const inserted=await db.query(`INSERT INTO report_date_claims(user_id,report_date,state)
    VALUES($1,$2,'draft') ON CONFLICT DO NOTHING RETURNING id,state`,[userId,reportDate])
  if(inserted.rows[0]) return inserted.rows[0]
  const r=await db.query(`SELECT id,state FROM report_date_claims WHERE user_id=$1 AND report_date=$2
    AND state IN ('draft','consumed') FOR UPDATE`,[userId,reportDate])
  if(!r.rows[0]) throw conflict('A report or archived date claim already exists')
  return r.rows[0]
}
export async function saveDraft(env,user,form,draftId=null) {
  return withTransaction(env,async db=>{
    if(draftId){
      const old=await db.query('SELECT * FROM report_drafts WHERE id=$1 FOR UPDATE',[draftId]); const row=old.rows[0]
      if(!row) throw notFound(); if(row.user_id!==user.id) throw forbidden(); if(row.state!=='active') throw conflict()
      const claim=await db.query('SELECT state FROM report_date_claims WHERE id=$1 FOR UPDATE',[row.claim_id]); if(claim.rows[0]?.state!=='draft') throw conflict()
      await db.query('UPDATE report_drafts SET draft_data=$2,updated_at=now() WHERE id=$1',[draftId,form]);
      await writeAudit(db,user.id,'DRAFT_AUTOSAVED','Saved report draft','report_draft',draftId); return {id:draftId}
    }
    const claim=await claimDate(db,user.id,form.reportDate)
    if(claim.state==='consumed') throw conflict('A report already exists for this date')
    const prior=await db.query(`SELECT id FROM report_drafts WHERE claim_id=$1 AND state='active' FOR UPDATE`,[claim.id])
    if(prior.rows[0]) { await db.query('UPDATE report_drafts SET draft_data=$2,updated_at=now() WHERE id=$1',[prior.rows[0].id,form]); return {id:prior.rows[0].id} }
    const shift=await db.query('SELECT assigned_shift_id FROM users WHERE id=$1',[user.id])
    if(!shift.rows[0]?.assigned_shift_id) throw conflict('No shift is assigned')
    const result=await db.query(`INSERT INTO report_drafts(user_id,claim_id,report_date,shift_id,draft_data)
      VALUES($1,$2,$3,$4,$5) RETURNING id`,[user.id,claim.id,form.reportDate,shift.rows[0].assigned_shift_id,form])
    await writeAudit(db,user.id,'DRAFT_CREATED','Created report draft','report_draft',result.rows[0].id); return result.rows[0]
  })
}
export async function getDrafts(env,user) {
  const r=await withTransaction(env,db=>db.query(`SELECT id,report_date,shift_id,draft_data,created_at,updated_at
    FROM report_drafts WHERE user_id=$1 AND state='active' ORDER BY updated_at DESC`,[user.id])); return r.rows
}
export async function archiveDraft(env,user,draftId) {
  return withTransaction(env,async db=>{
    const r=await db.query('SELECT * FROM report_drafts WHERE id=$1 FOR UPDATE',[draftId]); const d=r.rows[0]
    if(!d) throw notFound(); if(d.user_id!==user.id && user.role!=='ADMIN') throw forbidden(); if(d.state!=='active') throw conflict()
    await db.query(`UPDATE report_drafts SET state='archived',claim_state='archived',archived_at=now(),updated_at=now() WHERE id=$1`,[draftId])
    await db.query(`UPDATE report_date_claims SET state='archived',archived_at=now(),updated_at=now() WHERE id=$1 AND state='draft'`,[d.claim_id])
    await writeAudit(db,user.id,'DRAFT_ARCHIVED','Archived report draft','report_draft',draftId); return {id:draftId}
  })
}
export async function submitReport(env,user,draftId) {
  return withTransaction(env,async db=>{
    const r=await db.query('SELECT * FROM report_drafts WHERE id=$1 FOR UPDATE',[draftId]); const d=r.rows[0]
    if(!d) throw notFound(); if(d.user_id!==user.id) throw forbidden(); if(d.state!=='active') throw conflict()
    await db.query('SELECT id FROM report_date_claims WHERE id=$1 FOR UPDATE',[d.claim_id])
    const claim=await db.query('UPDATE report_date_claims SET state=\'consumed\',updated_at=now() WHERE id=$1 AND state=\'draft\' RETURNING id',[d.claim_id])
    if(!claim.rows[0]) throw conflict()
    const f=d.draft_data
    const report=await db.query(`INSERT INTO shift_reports(user_id,shift_id,report_date,claim_id,status,submission_at,
      general_comments,conclusion,prepared_by_name,supervisor_name,supervisor_comments)
      VALUES($1,$2,$3,$4,'submitted',now(),$5,$6,$7,$8,$9) RETURNING id`,
      [user.id,d.shift_id,d.report_date,d.claim_id,f.generalComments||null,f.conclusion||null,f.preparedByName||user.full_name,f.supervisorName||null,f.supervisorComments||null])
    const id=report.rows[0].id
    await db.query(`INSERT INTO call_statistics(shift_report_id,total_incoming_calls,total_handled_calls,total_missed_calls,total_disconnected_calls,total_callbacks,total_fully_resolved_calls,average_response_time,target_response_time,response_time_unit,response_time_assessment,additional_comments)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[id,...['totalIncomingCalls','totalHandledCalls','totalMissedCalls','totalDisconnectedCalls','totalCallbacks','totalFullyResolvedCalls'].map(k=>Number(f[k]||0)),f.averageResponseTime||null,f.targetResponseTime||null,f.responseTimeUnit||null,f.responseTimeAssessment||null,f.statisticsComments||null])
    await db.query(`INSERT INTO report_revisions(report_id,revision_number,actor_user_id,snapshot,change_reason)
      VALUES($1,1,$2,$3,'Initial submission')`,[id,user.id,f])
    await db.query(`DELETE FROM report_drafts WHERE id=$1`,[draftId])
    await writeAudit(db,user.id,'REPORT_SUBMITTED','Submitted shift report','shift_report',id)
    return {id}
  })
}
export async function requestEdit(env,user,reportId,reason) {
  return withTransaction(env,async db=>{
    const r=await db.query('SELECT * FROM shift_reports WHERE id=$1 FOR UPDATE',[reportId]); const report=r.rows[0]
    if(!report) throw notFound(); if(report.user_id!==user.id) throw forbidden(); if(report.status!=='submitted') throw conflict()
    const result=await db.query(`INSERT INTO report_edit_requests(report_id,requested_by,reason) VALUES($1,$2,$3) RETURNING id`,[reportId,user.id,reason])
    await writeAudit(db,user.id,'EDIT_REQUESTED','Requested report edit','shift_report',reportId); return result.rows[0]
  })
}
export async function decideEdit(env,admin,requestId,approve,reason,windowMinutes=60) {
  return withTransaction(env,async db=>{
    const r=await db.query(`SELECT q.*,r.status AS report_status FROM report_edit_requests q JOIN shift_reports r ON r.id=q.report_id WHERE q.id=$1 FOR UPDATE OF q,r`,[requestId]); const q=r.rows[0]
    if(!q) throw notFound(); if(q.status!=='pending'||q.report_status!=='submitted') throw conflict()
    await db.query(`UPDATE report_edit_requests SET status=$2,reviewed_by=$3,decision_at=now(),decision_reason=$4,approved_until=CASE WHEN $2='approved' THEN now()+($5::text||' minutes')::interval END WHERE id=$1`,[requestId,approve?'approved':'rejected',admin.id,reason||null,windowMinutes])
    if(approve) await db.query("UPDATE shift_reports SET status='edit_open',updated_at=now() WHERE id=$1",[q.report_id])
    await writeAudit(db,admin.id,approve?'EDIT_APPROVED':'EDIT_REJECTED','Reviewed report edit request','shift_report',q.report_id)
    return {id:requestId,status:approve?'approved':'rejected'}
  })
}
export async function autosaveApprovedEdit(env,user,requestId,form) {
  return withTransaction(env,async db=>{
    const r=await db.query(`SELECT q.*,r.user_id,r.status AS report_status FROM report_edit_requests q JOIN shift_reports r ON r.id=q.report_id WHERE q.id=$1 FOR UPDATE OF q,r`,[requestId]); const q=r.rows[0]
    if(!q) throw notFound(); if(q.requested_by!==user.id) throw forbidden(); if(q.status!=='approved'||q.report_status!=='edit_open'||new Date(q.approved_until)<=new Date()) throw conflict('Edit approval expired or is no longer active')
    await db.query(`INSERT INTO report_edit_drafts(edit_request_id,report_id,user_id,draft_data) VALUES($1,$2,$3,$4)
      ON CONFLICT(edit_request_id) DO UPDATE SET draft_data=EXCLUDED.draft_data,updated_at=now()`,[requestId,q.report_id,user.id,form])
    return {requestId,saved:true}
  })
}
export async function finalizeApprovedEdit(env,user,requestId) {
  return withTransaction(env,async db=>{
    const r=await db.query(`SELECT q.*,r.user_id,r.status AS report_status FROM report_edit_requests q JOIN shift_reports r ON r.id=q.report_id WHERE q.id=$1 FOR UPDATE OF q,r`,[requestId]); const q=r.rows[0]
    if(!q) throw notFound(); if(q.requested_by!==user.id) throw forbidden(); if(q.status!=='approved'||q.report_status!=='edit_open'||new Date(q.approved_until)<=new Date()) throw conflict('Edit approval expired or is no longer active')
    const dr=await db.query('SELECT * FROM report_edit_drafts WHERE edit_request_id=$1 FOR UPDATE',[requestId]); if(!dr.rows[0]) throw conflict('No saved edit was found')
    const old=await db.query(`SELECT r.*,to_jsonb(s) AS statistics FROM shift_reports r LEFT JOIN call_statistics s ON s.shift_report_id=r.id WHERE r.id=$1`,[q.report_id])
    const nextNumber=await db.query('SELECT COALESCE(MAX(revision_number),0)+1 AS n FROM report_revisions WHERE report_id=$1',[q.report_id])
    const f=dr.rows[0].draft_data
    await db.query(`UPDATE shift_reports SET general_comments=$2,conclusion=$3,updated_at=now(),submission_at=now(),status='submitted' WHERE id=$1`,[q.report_id,f.generalComments||null,f.conclusion||null])
    await db.query(`UPDATE call_statistics SET total_incoming_calls=$2,total_handled_calls=$3,total_missed_calls=$4,total_disconnected_calls=$5,total_callbacks=$6,total_fully_resolved_calls=$7,updated_at=now() WHERE shift_report_id=$1`,[q.report_id,...['totalIncomingCalls','totalHandledCalls','totalMissedCalls','totalDisconnectedCalls','totalCallbacks','totalFullyResolvedCalls'].map(k=>Number(f[k]||0))])
    const final=await db.query(`SELECT r.*,to_jsonb(s) AS statistics FROM shift_reports r LEFT JOIN call_statistics s ON s.shift_report_id=r.id WHERE r.id=$1`,[q.report_id])
    await db.query('INSERT INTO report_revisions(report_id,revision_number,actor_user_id,edit_request_id,snapshot,change_reason) VALUES($1,$2,$3,$4,$5,$6)',[q.report_id,nextNumber.rows[0].n,user.id,requestId,final.rows[0],'Approved revision'])
    await db.query("UPDATE report_edit_requests SET status='completed',decision_at=now(),approved_until=NULL WHERE id=$1",[requestId])
    await db.query('DELETE FROM report_edit_drafts WHERE edit_request_id=$1',[requestId])
    await writeAudit(db,user.id,'REPORT_RESUBMITTED','Resubmitted revised report','shift_report',q.report_id); return {id:q.report_id}
  })
}
