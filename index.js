const CODE = /^[A-Z0-9]{6}$/
const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }
})
const rand = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = ''; for (let i = 0; i < 6; i++) s += a[crypto.getRandomValues(new Uint8Array(1))[0] % a.length]
  return s
}
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return json({})
    const url = new URL(req.url)
    if (url.pathname === '/create' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}))
      let code = (body.code || '').toUpperCase()
      if (code) {
        if (!CODE.test(code)) return json({ error: 'bad_code' }, 400)
        if (await env.ROOMS.get(code)) return json({ error: 'already_created' }, 409)
      } else {
        for (let i = 0; i < 20; i++) { const c = rand(); if (!(await env.ROOMS.get(c))) { code = c; break } }
        if (!code) return json({ error: 'full' }, 503)
      }
      await env.ROOMS.put(code, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 14 })
      return json({ code })
    }
    if (url.pathname === '/exists' && req.method === 'GET') {
      const code = (url.searchParams.get('code') || '').toUpperCase()
      if (!CODE.test(code)) return json({ error: 'bad_code' }, 400)
      const seen = await env.ROOMS.get(code)
      if (seen) await env.ROOMS.put(code, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 14 })
      return json({ exists: !!seen })
    }
    return json({ error: 'not_found' }, 404)
  }
}
