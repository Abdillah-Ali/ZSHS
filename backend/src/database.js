import pg from 'pg'

const { Client } = pg

function databaseUrl(env) {
  const value = env?.HYPERDRIVE?.connectionString || env?.DATABASE_URL
  if (!value) throw new Error('Database is not configured')
  return value
}

export async function withClient(env, operation) {
  const client = new Client({ connectionString: databaseUrl(env), connectionTimeoutMillis: 8000 })
  await client.connect()
  try { return await operation(client) } finally { await client.end() }
}

export async function withTransaction(env, operation) {
  return withClient(env, async (client) => {
    return runTransaction(client,operation)
  })
}

export async function runTransaction(client,operation) {
  await client.query('BEGIN')
  try { const result=await operation(client); await client.query('COMMIT'); return result }
  catch(error) { try { await client.query('ROLLBACK') } catch { /* preserve original error */ }; throw error }
}

export async function queryDatabase(env, sql, values = []) {
  return withClient(env, (client) => client.query(sql, values))
}

export function isDatabaseConfigured(env) {
  return Boolean(env?.HYPERDRIVE?.connectionString || env?.DATABASE_URL)
}
