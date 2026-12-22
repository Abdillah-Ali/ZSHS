import test from 'node:test'
import assert from 'node:assert/strict'
import { runTransaction } from '../src/database.js'
import { hashPassword, verifyPassword, tokenDigest } from '../src/auth/passwords.js'
import { dateOnly, objectBody } from '../src/lib/validation.js'

test('transaction commits after operation succeeds',async()=>{const calls=[];const db={query:async q=>{calls.push(q);return {rows:[]}}};assert.equal(await runTransaction(db,async()=>7),7);assert.deepEqual(calls,['BEGIN','COMMIT'])})
test('transaction rolls back and preserves operation error',async()=>{const calls=[];const db={query:async q=>{calls.push(q);return {rows:[]}}};await assert.rejects(runTransaction(db,async()=>{throw Error('expected')}),/expected/);assert.deepEqual(calls,['BEGIN','ROLLBACK'])})
test('password hash verifies and rejects wrong password',async()=>{const hash=await hashPassword('correct horse battery staple');assert.equal(await verifyPassword('correct horse battery staple',hash),true);assert.equal(await verifyPassword('wrong password',hash),false);assert.equal(hash.includes('correct horse'),false)})
test('validates input shapes and date strings',()=>{assert.equal(dateOnly('2026-06-12'),'2026-06-12');assert.throws(()=>dateOnly('12/06/2026'));assert.throws(()=>objectBody([]))})
test('session token is represented by a one-way digest',async()=>{assert.notEqual(await tokenDigest('private-token'),'private-token')})
