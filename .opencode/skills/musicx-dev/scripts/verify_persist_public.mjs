import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { APP_BASE as BASE, API_BASE as API, CHROME, RUNTIME_DIR, TOKEN } from './skill_env.mjs'

const PROFILE = path.join(RUNTIME_DIR, 'chrome-verify-profile3')
const PORT = Number(process.env.MX_CDP_PORT || 9336)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.rmSync(PROFILE, { recursive: true, force: true })

const ADMIN_HEADERS = { Cookie: `musicx_session=${TOKEN}`, 'X-Requested-With': 'MusicX' }
async function api(method, path, body, cookieHeader = `musicx_session=${TOKEN}`) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Cookie: cookieHeader, 'X-Requested-With': 'MusicX', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`api ${method} ${path}: ${r.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}
async function loginApi(username, password) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'MusicX' },
    body: JSON.stringify({ username, password }),
  })
  if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`)
  const setCookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie')]
  const raw = setCookies.filter(Boolean).map((c) => c.split(';')[0]).join('; ')
  if (!raw) throw new Error('no login cookie')
  return raw
}

const libsInfo = await api('GET', '/admin/libraries')
const lei = libsInfo.items.find((l) => l.name === 'lei-music')
const lilu = libsInfo.items.find((l) => l.name === 'lilu-music')
if (!lei || !lilu) throw new Error('libraries not found')
const stamp = Date.now() % 100000000
const tmpViewName = `tmpview${stamp}`
const tmpViewPwd = 'tmpview12345'
const tmpFutureName = `tmpfut${stamp}`
const tmpFuturePwd = 'tmpfuture12345'
const tmpView = await api('POST', '/admin/users', {
  username: tmpViewName, display_name: '临时用户', password: tmpViewPwd, role: 'user', library_ids: [lei.id],
})
await api('PATCH', `/admin/libraries/${lilu.id}`, { grant_all_users: true })
const viewCookie = await loginApi(tmpViewName, tmpViewPwd)
const viewMe = await api('GET', '/me', undefined, viewCookie)
console.log('tmpview libraries after public toggle:', viewMe.libraries.map((l) => l.name))
if (viewMe.libraries.length !== 2 || !viewMe.libraries.some((l) => l.id === lilu.id)) throw new Error('existing ordinary user should see public library')

const tmpFuture = await api('POST', '/admin/users', {
  username: tmpFutureName, display_name: '未来用户', password: tmpFuturePwd, role: 'user', library_ids: [],
})
const futureCookie = await loginApi(tmpFutureName, tmpFuturePwd)
const futureMe = await api('GET', '/me', undefined, futureCookie)
console.log('future user libraries after public toggle:', futureMe.libraries.map((l) => l.name))
if (futureMe.libraries.length !== 1 || futureMe.libraries[0].id !== lilu.id) throw new Error('future ordinary user should see public library without grants')
console.log('temp users:', tmpViewName, tmpFutureName)

const chrome = spawn(
  CHROME,
  [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--mute-audio', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', `--user-data-dir=${PROFILE}`,
    '--window-size=1440,900', '--force-device-scale-factor=1', '--lang=zh-CN', 'about:blank',
  ],
  { stdio: 'ignore' },
)

let ws
let nextId = 1
const pending = new Map()
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
async function evalJS(expression) {
  try {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (res.exceptionDetails) {
      console.error('evalJS exception:', res.exceptionDetails.text, res.exceptionDetails.exception?.description ?? '')
      return undefined
    }
    return res.result?.value
  } catch (err) {
    console.error('evalJS error:', err.message)
    return undefined
  }
}
async function waitFor(expr, timeout = 20000, label = expr) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const v = await evalJS(`(() => { try { return (${expr}) } catch (e) { return false } })()`)
    if (v) return v
    await sleep(150)
  }
  throw new Error(`timeout waiting for: ${label}`)
}
async function goto(urlPath) {
  await send('Page.navigate', { url: `${BASE}${urlPath}` })
  await sleep(350)
  await waitFor(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(urlPath.split('?')[0])}`, 15000, `navigate ${urlPath}`)
  await waitFor(`Boolean(document.querySelector('#root')?.children.length)`, 15000, 'react root')
}
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(path.join(RUNTIME_DIR, name), Buffer.from(s.data, 'base64'))
  console.log('saved', name)
}
async function clickButtonText(text, scopeExpr = 'document') {
  const ok = await evalJS(`(() => {
    const scope = ${scopeExpr}
    const btn = [...scope.querySelectorAll('button')].find((b) => b.textContent.replace(/\\s+/g,'').includes(${JSON.stringify(text)}))
    if (!btn) return false
    btn.click()
    return true
  })()`)
  if (!ok) throw new Error(`button not found: ${text}`)
}
async function setInput(selector, value) {
  const ok = await evalJS(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return false
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(el, ${JSON.stringify(value)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error(`input not found: ${selector}`)
}
async function loginUI(username, password) {
  await waitFor(`Boolean(document.querySelector('input[placeholder="输入用户名"]'))`, 15000, 'login form')
  await setInput('input[placeholder="输入用户名"]', username)
  await setInput('input[placeholder="输入密码"]', password)
  await evalJS(`document.querySelector('form button[type="submit"]').click()`)
  await waitFor(`location.pathname === '/' && Boolean(document.querySelector('aside'))`, 20000, 'login complete')
}
async function openQueueAndCount() {
  await waitFor(`Boolean(document.querySelector('button[aria-label="播放队列"]'))`, 15000, 'queue button')
  const open = await evalJS(`(() => { const b = document.querySelector('button[aria-label="播放队列"]'); if (!b.getAttribute('aria-pressed').includes('true')) b.click(); return true })()`)
  await waitFor(`Boolean([...document.querySelectorAll('aside')].find((a) => a.querySelector('button[aria-label="关闭播放队列"]')))`, 10000, 'queue panel')
  const info = await evalJS(`(() => {
    const aside = [...document.querySelectorAll('aside')].find((a) => a.querySelector('button[aria-label="关闭播放队列"]'))
    const rows = [...aside.querySelectorAll('.group.flex')]
    return { rows: rows.length, header: aside.innerText.slice(0, 80), first: rows[0]?.innerText?.slice(0, 100) }
  })()`)
  await evalJS(`(() => {
    const aside = [...document.querySelectorAll('aside')].find((a) => a.querySelector('button[aria-label="关闭播放队列"]'))
    aside.querySelector('button[aria-label="关闭播放队列"]').click()
  })()`)
  return info
}
function playerTitleAndState() {
  return evalJS(`(() => {
    const bar = document.querySelector('div.fixed.bottom-0')
    if (!bar) return null
    const title = bar.querySelector('a[href^="/songs/"]')?.textContent?.trim() ?? null
    const playBtn = bar.querySelector('button[aria-label="播放"], button[aria-label="暂停"]')
    return { title, playLabel: playBtn?.getAttribute('aria-label') ?? null, barText: bar.innerText.slice(0, 100) }
  })()`)
}

try {
  let target
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      target = list.find((t) => t.type === 'page')
      if (target?.webSocketDebuggerUrl) break
    } catch {}
    await sleep(250)
  }
  if (!target) throw new Error('chrome target not found')
  ws = new WebSocket(target.webSocketDebuggerUrl)
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`))
      else resolve(msg.result)
    }
  }
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Network.clearBrowserCache')

  // 1) Login via UI as temp ordinary user
  await goto('/login')
  await loginUI(tmpViewName, tmpViewPwd)
  console.log('logged in as', tmpViewName)

  // 2) Play all songs and verify snapshot is saved
  await goto('/songs')
  await waitFor(`document.querySelectorAll('button[aria-label^="播放 "]').length > 0`, 20000, 'songs rows')
  await clickButtonText('播放全部')
  await waitFor(`Boolean(document.querySelector('div.fixed.bottom-0 a[href^="/songs/"]'))`, 15000, 'player bar')
  await sleep(2600)
  const beforeReload = await playerTitleAndState()
  const snapshot = await evalJS(`(() => {
    const key = 'musicx:player-state:v1:' + ${JSON.stringify(tmpView.id)}
    const raw = localStorage.getItem(key)
    if (!raw) return { exists: false, keys: Object.keys(localStorage) }
    const data = JSON.parse(raw)
    return { exists: true, queueLen: data.queue?.length, index: data.index, currentTitle: data.queue?.[data.index]?.title, currentTime: data.currentTime, shuffle: data.shuffle, repeat: data.repeat }
  })()`)
  console.log('before reload:', JSON.stringify(beforeReload), 'snapshot:', JSON.stringify(snapshot))
  if (!snapshot.exists || snapshot.queueLen < 10) throw new Error('queue snapshot was not persisted')
  if (!beforeReload?.title) throw new Error('player bar title missing')
  const queueBefore = await openQueueAndCount()
  console.log('queue before reload:', JSON.stringify(queueBefore))

  // 3) Reload page — last track and queue should be restored, paused
  await send('Page.reload')
  await sleep(300)
  await waitFor(`location.pathname === '/songs' && document.readyState === 'complete' && Boolean(document.querySelector('#root')?.children.length)`, 15000, 'reload songs page')
  await waitFor(`Boolean(document.querySelector('div.fixed.bottom-0 a[href^="/songs/"]'))`, 15000, 'restored player bar')
  const afterReload = await playerTitleAndState()
  const queueAfterReload = await openQueueAndCount()
  console.log('after reload:', JSON.stringify(afterReload), 'queue:', JSON.stringify(queueAfterReload))
  if (afterReload.title !== beforeReload.title) throw new Error(`track not restored after reload: ${afterReload.title} != ${beforeReload.title}`)
  if (afterReload.playLabel !== '播放') throw new Error('restored track should be paused')
  if (queueAfterReload.rows < 10) throw new Error(`queue not restored after reload: ${queueAfterReload.rows}`)
  await shot('verify-feature-restore-reload.png')

  // 4) Logout and login again — queue and last track should still be restored
  await evalJS(`(() => {
    const btn = [...document.querySelectorAll('aside button')].find((b) => b.textContent.trim() === '退出')
    btn.click()
  })()`)
  await waitFor(`location.pathname === '/login'`, 15000, 'logout to login page')
  const snapAfterLogout = await evalJS(`Boolean(localStorage.getItem('musicx:player-state:v1:' + ${JSON.stringify(tmpView.id)}))`)
  console.log('snapshot preserved after logout:', snapAfterLogout)
  if (!snapAfterLogout) throw new Error('snapshot should survive logout')
  await loginUI(tmpViewName, tmpViewPwd)
  await waitFor(`Boolean(document.querySelector('div.fixed.bottom-0 a[href^="/songs/"]'))`, 15000, 'restored player bar after relogin')
  await sleep(300)
  const afterRelogin = await playerTitleAndState()
  const queueAfterRelogin = await openQueueAndCount()
  console.log('after relogin:', JSON.stringify(afterRelogin), 'queue:', JSON.stringify(queueAfterRelogin))
  if (afterRelogin.title !== beforeReload.title) throw new Error(`track not restored after re-login: ${afterRelogin.title}`)
  if (queueAfterRelogin.rows < 10) throw new Error('queue not restored after re-login')
  if (!queueAfterRelogin.first?.includes(beforeReload.title)) throw new Error('first queue row should be the current track')
  await shot('verify-feature-restore-relogin.png')

  // 5) Admin UI: public library toggle and labels
  await send('Network.setCookie', { name: 'musicx_session', value: TOKEN, url: BASE, path: '/', httpOnly: true, sameSite: 'Lax' })
  await goto('/settings/libraries')
  await waitFor(`Boolean(document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]'))`, 15000, 'libraries page')
  const libState = await evalJS(`(() => {
    const cb = document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]')
    return { checked: cb.checked, disabled: cb.disabled, text: cb.closest('.flex.flex-col')?.innerText }
  })()`)
  console.log('admin library public state:', JSON.stringify(libState))
  if (!libState.checked || libState.disabled) throw new Error('lilu-music should be checked and enabled')
  if (!libState.text.includes('所有普通用户可见（无需单独授权）')) throw new Error('library metadata missing public text')

  // users page should show that ordinary users can see the public library without explicit grants
  await goto('/settings/users')
  await waitFor(`document.body.innerText.includes('@${tmpFutureName}')`, 15000, 'users page')
  const userCardText = await evalJS(`(() => {
    const card = [...document.querySelectorAll('.card')].find((c) => c.textContent.includes('@${tmpFutureName}'))
    return card?.innerText ?? ''
  })()`)
  console.log('future user card text:', userCardText.replace(/\\n/g, ' | '))
  if (!userCardText.includes('lilu-music') || !userCardText.includes('普通用户可见')) throw new Error('user card should show public library visibility')

  // create library modal copy
  await goto('/settings/libraries')
  await waitFor(`Boolean(document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]'))`, 15000, 'libraries page 2')
  await clickButtonText('添加媒体库')
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="添加媒体库"]'))`, 10000, 'create library modal')
  const modalText = await evalJS(`document.querySelector('[role="dialog"][aria-label="添加媒体库"]').innerText`)
  console.log('create library modal has new copy:', modalText.includes('授权给普通用户'), modalText.includes('之后新建的普通用户'))
  if (!modalText.includes('授权给普通用户') || !modalText.includes('之后新建的普通用户')) throw new Error('create library modal copy not updated')
  await evalJS(`document.querySelector('[role="dialog"][aria-label="添加媒体库"] button[aria-label="关闭"]').click()`)
  await sleep(250)

  // Uncheck public flag in UI and verify persisted
  await evalJS(`document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]').click()`)
  await waitFor(`!document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]').checked`, 10000, 'public checkbox unchecked')
  await sleep(400)
  const libAfter = await evalJS(`(() => {
    const cb = document.querySelector('input[aria-label="「lilu-music」是否对普通用户可见"]')
    return { checked: cb.checked, text: cb.closest('.flex.flex-col')?.innerText }
  })()`)
  console.log('admin library after uncheck:', JSON.stringify(libAfter))
  if (libAfter.checked) throw new Error('library checkbox should be unchecked')
  const libsAfter = await api('GET', '/admin/libraries')
  const liluAfter = libsAfter.items.find((l) => l.id === lilu.id)
  console.log('api lilu grant_all_users after UI toggle:', liluAfter.grant_all_users)
  if (liluAfter.grant_all_users) throw new Error('grant_all_users should be false after UI toggle')

  await send('Browser.close').catch(() => {})
} finally {
  try { ws?.close() } catch {}
  chrome.kill()
  await sleep(500)
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  console.log('TEMP_USERS', tmpViewName, tmpFutureName)
  console.log('TEMP_USER_IDS', tmpView.id, tmpFuture.id)
}
