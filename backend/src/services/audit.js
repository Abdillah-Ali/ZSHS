export async function writeAudit(db, actorId, action, description, relatedType=null, relatedId=null) {
  await db.query(`INSERT INTO audit_logs(actor_user_id,action,description,related_record_type,related_record_id)
    VALUES($1,$2,$3,$4,$5)`,[actorId,action,description,relatedType,relatedId])
}
