const encoder = new TextEncoder()
const ITERATIONS = 310000
const SALT_BYTES = 16

function base64(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))) }
function unbase64(value) { return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)) }
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256)
}
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('Password must contain 12 to 256 characters')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  return `pbkdf2-sha256$${ITERATIONS}$${base64(salt)}$${base64(await derive(password,salt))}`
}
export async function verifyPassword(password, encoded) {
  const [scheme, rounds, saltText, expectedText] = String(encoded || '').split('$')
  if (scheme !== 'pbkdf2-sha256' || Number(rounds) !== ITERATIONS || !saltText || !expectedText) return false
  const actual = new Uint8Array(await derive(password, unbase64(saltText)))
  const expected = unbase64(expectedText)
  if (actual.length !== expected.length) return false
  let diff=0; for (let i=0;i<actual.length;i++) diff |= actual[i]^expected[i]
  return diff===0
}
export async function tokenDigest(token) {
  return base64(await crypto.subtle.digest('SHA-256', encoder.encode(token)))
}
