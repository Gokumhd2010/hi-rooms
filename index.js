const CODE = /^\d{6}$/
const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type'
  }
})
const rand = () => String(Array.from(crypto.getRandomValues(new Uint32Array(1)))[0] % 1000000).padStart(6, '0')
const devOk = d => typeof d === 'string' && /^[\w-]{8,64}$/.test(d)
const TTL = 60 * 60 * 24 * 14

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return json({})
    const url = new URL(req.url)

    if (url.pathname === '/create' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const device = body.device
      if (!devOk(device)) return json({ error: 'bad_device' }, 400)
      let code = (body.code || '').trim()
      if (code) {
        if (!CODE.test(code)) return json({ error: 'bad_code' }, 400)
        if (await env.ROOMS.get(code)) return json({ error: 'already_created' }, 409)
      } else {
        for (let i = 0; i < 20; i++) { const c = rand(); if (!(await env.ROOMS.get(c))) { code = c; break } }
        if (!code) return json({ error: 'full' }, 503)
      }
      await env.ROOMS.put(code, JSON.stringify({ owner: device, t: Date.now() }), { expirationTtl: TTL })
      return json({ code })
    }

    if (url.pathname === '/exists' && req.method === 'GET') {
      const code = (url.searchParams.get('code') || '').trim()
      if (!CODE.test(code)) return json({ error: 'bad_code' }, 400)
      return json({ exists: !!(await env.ROOMS.get(code)) })
    }

    if (url.pathname === '/ban' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const { code, host, device } = body
      if (!CODE.test(code || '') || !devOk(host) || !devOk(device)) return json({ error: 'bad_request' }, 400)
      if (device === host) return json({ error: 'cannot_ban_self' }, 400)
      const roomRaw = await env.ROOMS.get(code)
      if (!roomRaw) return json({ error: 'no_such_room' }, 404)
      let owner; try { owner = JSON.parse(roomRaw).owner } catch { owner = null }
      if (owner !== host) return json({ error: 'not_host' }, 403)
      let list = []; try { list = JSON.parse(await env.ROOMS.get('ban:' + code) || '[]') } catch {}
      list = list.filter(b => b.device !== device)
      list.push({ device, name: String(body.name || 'Player').slice(0, 20) })
      await env.ROOMS.put('ban:' + code, JSON.stringify(list.slice(0, 200)), { expirationTtl: TTL })
      return json({ ok: true })
    }

    if (url.pathname === '/unban' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const { code, host, device } = body
      if (!CODE.test(code || '') || !devOk(host) || !devOk(device)) return json({ error: 'bad_request' }, 400)
      const roomRaw = await env.ROOMS.get(code)
      let owner; try { owner = JSON.parse(roomRaw || '{}').owner } catch { owner = null }
      if (roomRaw && owner !== host) return json({ error: 'not_host' }, 403)
      let list = []; try { list = JSON.parse(await env.ROOMS.get('ban:' + code) || '[]') } catch {}
      list = list.filter(b => b.device !== device)
      await env.ROOMS.put('ban:' + code, JSON.stringify(list), { expirationTtl: TTL })
      return json({ ok: true })
    }

    if (url.pathname === '/banned' && req.method === 'GET') {
      const code = (url.searchParams.get('code') || '').trim(), device = url.searchParams.get('device') || ''
      if (!CODE.test(code) || !devOk(device)) return json({ error: 'bad_request' }, 400)
      let list = []; try { list = JSON.parse(await env.ROOMS.get('ban:' + code) || '[]') } catch {}
      return json({ banned: list.some(b => b.device === device) })
    }

    if (url.pathname === '/bannedlist' && req.method === 'GET') {
      const code = (url.searchParams.get('code') || '').trim(), host = url.searchParams.get('host') || ''
      if (!CODE.test(code) || !devOk(host)) return json({ error: 'bad_request' }, 400)
      const roomRaw = await env.ROOMS.get(code)
      let owner; try { owner = JSON.parse(roomRaw || '{}').owner } catch { owner = null }
      if (owner !== host) return json({ list: [] })
      let list = []; try { list = JSON.parse(await env.ROOMS.get('ban:' + code) || '[]') } catch {}
      return json({ list })
    }

    if (url.pathname === '/delete' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const { code, device } = body
      if (!CODE.test(code || '') || !devOk(device)) return json({ error: 'bad_request' }, 400)
      const roomRaw = await env.ROOMS.get(code)
      if (!roomRaw) return json({ ok: true }) // already gone, nothing to do
      let owner; try { owner = JSON.parse(roomRaw).owner } catch { owner = null }
      if (owner !== device) return json({ error: 'not_host' }, 403)
      await env.ROOMS.delete(code)
      await env.ROOMS.delete('ban:' + code)
      return json({ ok: true })
    }

    if (url.pathname === '/isowner' && req.method === 'GET') {
      const code = (url.searchParams.get('code') || '').trim(), device = url.searchParams.get('device') || ''
      if (!CODE.test(code) || !devOk(device)) return json({ error: 'bad_request' }, 400)
      const roomRaw = await env.ROOMS.get(code)
      let owner; try { owner = JSON.parse(roomRaw || '{}').owner } catch { owner = null }
      return json({ owner: !!roomRaw && owner === device, exists: !!roomRaw })
    }

    if (url.pathname === '/admin/wipe' && (req.method === 'GET' || req.method === 'POST')) {
      if (url.searchParams.get('key') !== 'wipe2010') return json({ error: 'forbidden' }, 403)
      let deleted = 0, cursor
      do {
        const page = await env.ROOMS.list({ cursor })
        for (const k of page.keys) { await env.ROOMS.delete(k.name); deleted++ }
        cursor = page.list_complete ? null : page.cursor
      } while (cursor)
      return json({ wiped: deleted })
    }

    return json({ error: 'not_found' }, 404)
  }
}
