import { API_BASE, APP_BASE, TOKEN } from './skill_env.mjs'

const BASE = API_BASE
const cookie = `musicx_session=${TOKEN}`

async function req(method, path, body, withCookie = true) {
  const headers = {}
  if (withCookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET') headers['X-Requested-With'] = 'MusicX'
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

const me = await req('GET', '/me')
if (me.status !== 200) throw new Error(`/me ${me.status} ${JSON.stringify(me.data)}`)
const originalAvatar = me.data.user.avatar
console.log('me:', me.data.user.username, me.data.user.role, 'avatar len', originalAvatar.length, 'libraries', me.data.libraries.map((l) => `${l.name}:${l.track_count}`).join(', '))

const rank1 = await req('GET', '/history/rankings?page=1&page_size=5')
const rank2 = await req('GET', '/history/rankings?page=2&page_size=5')
console.log('rankings p1:', rank1.status, 'total', rank1.data.total, rank1.data.items.map((r) => `${r.track.title}(${r.play_count})`).join(' | '))
console.log('rankings p2:', rank2.status, rank2.data.items.map((r) => `${r.track.title}(${r.play_count})`).join(' | '))
const counts = rank1.data.items.map((r) => r.play_count)
if (counts.some((c, i) => i > 0 && counts[i - 1] < c)) throw new Error('rankings not sorted desc')
if (rank1.data.total < 1 || rank2.data.total !== rank1.data.total) throw new Error('unexpected ranking total')
const expectedP1 = Math.min(5, rank1.data.total)
const expectedP2 = Math.max(0, Math.min(5, rank1.data.total - 5))
if (rank1.data.items.length !== expectedP1) throw new Error('unexpected ranking page 1 content')
if (rank2.data.items.length !== expectedP2) throw new Error('unexpected ranking page 2 content')
if (typeof rank1.data.items[0].total_ms_played !== 'number' || rank1.data.items[0].last_played_at <= 0) throw new Error('ranking fields missing')

const noAuth = await req('GET', '/history/rankings', undefined, false)
console.log('rankings without cookie:', noAuth.status, noAuth.data?.error?.code)
if (noAuth.status !== 401) throw new Error('rankings should require auth')

const tiny = 'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64')
if (!originalAvatar) {
  const set = await req('PATCH', '/me', { avatar: tiny })
  console.log('set avatar:', set.status, set.data.user?.avatar === tiny)
  if (set.status !== 200 || set.data.user?.avatar !== tiny) throw new Error('avatar set failed')
  const bad = await req('PATCH', '/me', { avatar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })
  console.log('reject svg avatar:', bad.status, bad.data?.error?.code)
  if (bad.status !== 400) throw new Error('svg avatar should be rejected')
  const check = await req('GET', '/me')
  if (check.data.user.avatar !== tiny) throw new Error('avatar not persisted')
  const reset = await req('PATCH', '/me', { avatar: '' })
  console.log('reset avatar:', reset.status, JSON.stringify(reset.data.user?.avatar))
  if (reset.status !== 200 || reset.data.user.avatar !== '') throw new Error('avatar reset failed')
}

const libs = await req('GET', '/admin/libraries')
console.log('admin libraries:', libs.status, libs.data.items.map((l) => `${l.name}(${l.track_count}${l.scan_frequency ? ',' + l.scan_frequency : ''})`).join(' | '))
const scans = await req('GET', '/admin/scans?limit=5')
console.log('admin scans:', scans.status, scans.data.items.length, 'recent')
const users = await req('GET', '/admin/users')
console.log('admin users:', users.status, users.data.items.map((u) => `${u.username}:${u.role}:avatar${u.avatar?.length ?? '?'}`).join(', '))
const html = await fetch(`${APP_BASE}/settings/libraries`)
console.log('SPA /settings/libraries:', html.status, (await html.text()).includes('<div id="root">'))
console.log('SMOKE OK')
