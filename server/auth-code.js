import { createHmac, createSign, randomInt, timingSafeEqual } from 'node:crypto'

const projectId = process.env.FIREBASE_PROJECT_ID || 'quran-1bc60'
const publicApiKey = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyCpBWZFCNRvtwwdC88WHtQgg3vo48C8oQ'
const firestoreBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`
const identityBase = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const OAUTH_SCOPE = 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore'

let cachedAccessToken = ''
let cachedTokenExpiresAt = 0

export class AuthCodeError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function credentials() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  if (!raw) throw new AuthCodeError(503, 'backend_not_configured', 'إعداد إرسال الرموز غير مكتمل بعد.')
  try {
    const value = JSON.parse(raw)
    const clientEmail = value.client_email
    const privateKey = String(value.private_key || '').replace(/\\n/gu, '\n')
    if (!clientEmail || !privateKey) throw new Error('missing service-account fields')
    return { clientEmail, privateKey, tokenUri: value.token_uri || TOKEN_URL }
  } catch {
    throw new AuthCodeError(503, 'backend_not_configured', 'إعداد إرسال الرموز غير مكتمل بعد.')
  }
}

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

async function accessToken() {
  if (cachedAccessToken && cachedTokenExpiresAt > Date.now() + 60_000) return cachedAccessToken
  const { clientEmail, privateKey, tokenUri } = credentials()
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = base64url(JSON.stringify({
    iss: clientEmail,
    scope: OAUTH_SCOPE,
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }))
  const unsigned = `${header}.${claim}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  const assertion = `${unsigned}.${signer.sign(privateKey, 'base64url')}`
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.access_token) throw new AuthCodeError(503, 'backend_not_configured', 'تعذّر الاتصال بإعدادات Firebase الآمنة.')
  cachedAccessToken = result.access_token
  cachedTokenExpiresAt = Date.now() + Number(result.expires_in || 3600) * 1000
  return cachedAccessToken
}

function hmac(value) {
  const { privateKey } = credentials()
  return createHmac('sha256', privateKey).update(value).digest('hex')
}

function documentUrl(collection, id) {
  return `${firestoreBase}/${collection}/${encodeURIComponent(id)}`
}

function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => {
    if ('stringValue' in field) return [key, field.stringValue]
    if ('integerValue' in field) return [key, Number(field.integerValue)]
    if ('booleanValue' in field) return [key, field.booleanValue]
    return [key, null]
  }))
}

function encodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => {
    if (typeof value === 'number') return [key, { integerValue: String(value) }]
    if (typeof value === 'boolean') return [key, { booleanValue: value }]
    return [key, { stringValue: String(value) }]
  }))
}

async function firestoreRequest(url, method = 'GET', body) {
  const token = await accessToken()
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new AuthCodeError(503, 'backend_not_configured', 'تعذّر حفظ رمز التحقق بأمان.')
  if (response.status === 204) return null
  return response.json().catch(() => null)
}

async function readDocument(collection, id) {
  const document = await firestoreRequest(documentUrl(collection, id))
  return document?.fields ? decodeFields(document.fields) : null
}

async function writeDocument(collection, id, fields) {
  const url = new URL(documentUrl(collection, id))
  for (const key of Object.keys(fields)) url.searchParams.append('updateMask.fieldPaths', key)
  await firestoreRequest(url, 'PATCH', { fields: encodeFields(fields) })
}

async function deleteDocument(collection, id) {
  const token = await accessToken()
  const response = await fetch(documentUrl(collection, id), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok && response.status !== 404) throw new AuthCodeError(503, 'backend_not_configured', 'تعذّر إنهاء رمز التحقق.')
}

async function identityRequest(method, body) {
  const token = await accessToken()
  const response = await fetch(`${identityBase}/${method}?key=${encodeURIComponent(publicApiKey)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const errorCode = data?.error?.message || ''
    if (errorCode.includes('EMAIL_EXISTS')) throw new AuthCodeError(409, 'email_in_use', 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.')
    if (errorCode.includes('INVALID_PASSWORD') || errorCode.includes('WEAK_PASSWORD')) throw new AuthCodeError(400, 'weak_password', 'استخدم كلمة مرور من ٨ أحرف على الأقل.')
    if (errorCode.includes('USER_NOT_FOUND')) throw new AuthCodeError(400, 'account_not_found', 'تعذّر إتمام الطلب لهذا البريد.')
    throw new AuthCodeError(503, 'identity_request_failed', 'تعذّر إتمام الطلب مع Firebase. تأكد من إعداد صلاحيات الخادم.')
  }
  return data
}

async function findUser(email) {
  const data = await identityRequest('accounts:lookup', { email: [email] })
  return Array.isArray(data.users) ? data.users[0] || null : null
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)
}

function otpDigest(purpose, email, code) {
  return hmac(`otp:${purpose}:${email}:${code}`)
}

function codeId(purpose, email) {
  return hmac(`email:${purpose}:${email}`)
}

function requestIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : String(req.headers['x-real-ip'] || 'unknown')
  return hmac(`ip:${ip}`)
}

async function enforceRateLimit(email, purpose, ipHash, now) {
  const emailRateId = hmac(`rate-email:${purpose}:${email}`)
  const emailDoc = await readDocument('authEmailRateLimits', emailRateId)
  const emailWindowStart = emailDoc?.windowStartedAt && now - emailDoc.windowStartedAt < 60 * 60 * 1000
    ? emailDoc.windowStartedAt : now
  const emailSends = emailDoc?.windowStartedAt === emailWindowStart ? Number(emailDoc.count || 0) : 0
  if (emailDoc?.lastSentAt && now - emailDoc.lastSentAt < 60_000) throw new AuthCodeError(429, 'wait_before_resend', 'انتظر دقيقة قبل طلب رمز آخر.')
  if (emailSends >= 5) throw new AuthCodeError(429, 'email_rate_limited', 'وصلت إلى الحد المؤقت للرموز. حاول لاحقًا.')

  const ipDoc = await readDocument('authEmailRateLimits', ipHash)
  const ipWindowStart = ipDoc?.windowStartedAt && now - ipDoc.windowStartedAt < 60 * 60 * 1000 ? ipDoc.windowStartedAt : now
  const ipCount = ipDoc?.windowStartedAt === ipWindowStart ? Number(ipDoc.count || 0) : 0
  if (ipCount >= 10) throw new AuthCodeError(429, 'ip_rate_limited', 'طلبات كثيرة من هذا الجهاز. حاول بعد قليل.')

  await writeDocument('authEmailRateLimits', emailRateId, { windowStartedAt: emailWindowStart, count: emailSends + 1, lastSentAt: now })
  await writeDocument('authEmailRateLimits', ipHash, { windowStartedAt: ipWindowStart, count: ipCount + 1, updatedAt: now })
}

async function sendWithResend(email, purpose, code) {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.AUTH_EMAIL_FROM
  if (!apiKey || !from) throw new AuthCodeError(503, 'email_sender_not_configured', 'خدمة إرسال البريد لم تُربط بعد.')
  const isSignup = purpose === 'signup'
  const label = isSignup ? 'تأكيد البريد الإلكتروني' : 'إعادة تعيين كلمة المرور'
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `رمز ${label} — وِرد`,
      text: `رمزك هو ${code}. تنتهي صلاحيته خلال 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.`,
      html: `<div dir="rtl" style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#24342d"><h2>${label}</h2><p>اكتب الرمز التالي في صفحة وِرد لإكمال العملية:</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px;padding:16px;background:#f3f2e9;text-align:center;border-radius:12px">${code}</p><p>ينتهي الرمز خلال 10 دقائق، ويعمل مرة واحدة فقط.</p><p>إذا لم تطلب هذا الرمز، تجاهل الرسالة.</p></div>`,
    }),
  })
  if (!response.ok) throw new AuthCodeError(503, 'email_send_failed', 'تعذّر إرسال الرسالة. تحقق من نطاق الإرسال في خدمة البريد.')
}

export async function requestEmailCode({ email: rawEmail, purpose, req }) {
  const email = String(rawEmail || '').trim().toLowerCase()
  if (!validEmail(email)) throw new AuthCodeError(400, 'invalid_email', 'اكتب بريدًا إلكترونيًا صحيحًا.')
  if (!['signup', 'reset'].includes(purpose)) throw new AuthCodeError(400, 'invalid_request', 'طلب غير صالح.')

  const user = await findUser(email)
  if (purpose === 'signup' && user?.emailVerified) throw new AuthCodeError(409, 'email_in_use', 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.')
  if (purpose === 'reset' && (!user || !user.providerUserInfo?.some((provider) => provider.providerId === 'password'))) {
    return { ok: true, generic: true }
  }

  const id = codeId(purpose, email)
  const now = Date.now()
  await enforceRateLimit(email, purpose, requestIp(req), now)
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await writeDocument('authEmailCodes', id, {
    codeHash: otpDigest(purpose, email, code),
    expiresAt: now + 10 * 60 * 1000,
    attempts: 0,
    sentAt: now,
  })
  try { await sendWithResend(email, purpose, code) }
  catch (error) { await deleteDocument('authEmailCodes', id).catch(() => undefined); throw error }
  return { ok: true }
}

async function consumeEmailCode(email, purpose, code) {
  const id = codeId(purpose, email)
  const record = await readDocument('authEmailCodes', id)
  if (!record || record.expiresAt < Date.now()) {
    if (record) await deleteDocument('authEmailCodes', id).catch(() => undefined)
    throw new AuthCodeError(400, 'code_expired', 'الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزًا جديدًا.')
  }
  const expected = Buffer.from(record.codeHash || '', 'hex')
  const supplied = Buffer.from(otpDigest(purpose, email, code), 'hex')
  const matches = expected.length === supplied.length && timingSafeEqual(expected, supplied)
  if (!matches) {
    const attempts = Number(record.attempts || 0) + 1
    if (attempts >= 5) await deleteDocument('authEmailCodes', id)
    else await writeDocument('authEmailCodes', id, { attempts })
    throw new AuthCodeError(400, attempts >= 5 ? 'too_many_code_attempts' : 'wrong_code', attempts >= 5 ? 'انتهت محاولات الرمز. اطلب رمزًا جديدًا.' : 'الرمز غير صحيح. تحقق منه وحاول مرة أخرى.')
  }
  return id
}

export async function verifyEmailCode({ email: rawEmail, purpose, code: rawCode, password }) {
  const email = String(rawEmail || '').trim().toLowerCase()
  const code = String(rawCode || '').trim()
  if (!validEmail(email) || !/^\d{6}$/u.test(code) || !['signup', 'reset'].includes(purpose)) throw new AuthCodeError(400, 'invalid_request', 'أدخل البريد والرمز المكوّن من ٦ أرقام.')
  if (typeof password !== 'string' || password.length < 8) throw new AuthCodeError(400, 'weak_password', 'استخدم كلمة مرور من ٨ أحرف على الأقل.')
  if (password.length > 128) throw new AuthCodeError(400, 'weak_password', 'كلمة المرور طويلة أكثر من اللازم.')

  const recordId = await consumeEmailCode(email, purpose, code)
  if (purpose === 'signup') {
    const existing = await findUser(email)
    if (existing?.emailVerified) throw new AuthCodeError(409, 'email_in_use', 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب جديد.')
    if (existing) {
      await identityRequest('accounts:update', { localId: existing.localId, password, emailVerified: true, targetProjectId: projectId })
    } else {
      await identityRequest('accounts', { email, password, emailVerified: true })
    }
  } else {
    const existing = await findUser(email)
    if (!existing?.providerUserInfo?.some((provider) => provider.providerId === 'password')) throw new AuthCodeError(400, 'account_not_found', 'هذا الحساب غير متاح لإعادة تعيين كلمة المرور.')
    await identityRequest('accounts:update', { localId: existing.localId, password, emailVerified: true, targetProjectId: projectId })
  }
  await deleteDocument('authEmailCodes', recordId)
  return { ok: true }
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase()
}
