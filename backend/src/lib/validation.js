import { badRequest } from './errors.js'
export function objectBody(value) { if (!value || typeof value!=='object' || Array.isArray(value)) throw badRequest(); return value }
export function requiredString(value,name,max=500) { if(typeof value!=='string'||!value.trim()||value.length>max) throw badRequest(`${name} is required`); return value.trim() }
export function uuid(value,name='id') { if(typeof value!=='string'||! /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) throw badRequest(`${name} is invalid`); return value }
export function dateOnly(value) { if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw badRequest('Report date must use YYYY-MM-DD'); return value }
