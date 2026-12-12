import { AuthCodeError, requestEmailCode } from '../../server/auth-code.js'

function json(response, status, body) {
  response.status(status).setHeader('Cache-Control', 'no-store').json(body)
}

export default async function handler(request, response) {
  if (request.method !== 'POST') return json(response, 405, { error: 'method_not_allowed' })
  const origin = request.headers.origin
  const requestHost = String(request.headers['x-forwarded-host'] || request.headers.host || '').split(',')[0].trim()
  if (origin && requestHost) {
    try {
      if (new URL(origin).host !== requestHost) return json(response, 403, { error: 'origin_not_allowed' })
    } catch { return json(response, 403, { error: 'origin_not_allowed' }) }
  }

  try {
    const result = await requestEmailCode({ ...request.body, req: request })
    return json(response, 200, result)
  } catch (error) {
    if (error instanceof AuthCodeError) return json(response, error.status, { error: error.code, message: error.message })
    return json(response, 500, { error: 'internal_error', message: 'تعذّر إرسال الرمز الآن. حاول مرة أخرى لاحقًا.' })
  }
}
