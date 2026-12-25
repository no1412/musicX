import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { APP_BASE as BASE, API_BASE as API, CHROME, RUNTIME_DIR, TOKEN } from './skill_env.mjs'

const PROFILE = path.join(RUNTIME_DIR, 'chrome-verify-profile2')
const PORT = Number(process.env.MX_CDP_PORT || 9335)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.rmSync(PROFILE, { recursive: true, force: true })

const AUTH_HEADERS = { Cookie: `musicx_session=${TOKEN}`, 'X-Requested-With': 'MusicX' }
async function api(method, path, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { ...AUTH_HEADERS, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`api ${method} ${path}: ${r.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

const libsInfo = await api('GET', '/admin/libraries')
const requestedLib = process.env.MX_VERIFY_LIBRARY
const verifyLib = requestedLib
  ? libsInfo.items.find((l) => l.name === requestedLib || l.id === requestedLib)
  : libsInfo.items.find((l) => !l.grant_all_users)
if (!verifyLib) throw new Error('no suitable library found; set MX_VERIFY_LIBRARY to a non-public library name or id')
const LIB_CB = JSON.stringify(`input[aria-label="「${verifyLib.name}」是否对普通用户可见"]`)
console.log('verify library:', verifyLib.name, verifyLib.id)

// --- temp data setup ---
const playlistsBefore = await api('GET', '/playlists?page_size=200')
const stamp = Date.now()
const listA = await api('POST', '/playlists', { name: `临时测A${stamp}`, description: '' })
await sleep(15)
const listB = await api('POST', '/playlists', { name: `临时测B${stamp}`, description: '' })
const trackPage = await api('GET', '/tracks?page_size=1')
const tempTrack = trackPage.items[0]
await api('POST', `/playlists/${listA.id}/tracks`, { track_id: tempTrack.id })
console.log('setup playlists:', listA.name, listB.name, 'track:', tempTrack.title)

const tmpDir = RUNTIME_DIR
const avatarFile = path.join(tmpDir, 'tiny-avatar.png')
fs.writeFileSync(avatarFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP8z8AARAwMjDAGACcEAgH/2f2bAAAAAElFTkSuQmCC', 'base64'))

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
  await sleep(300)
  await waitFor(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(urlPath.split('?')[0])}`, 15000, `navigate ${urlPath}`)
  await waitFor(`Boolean(document.querySelector('#root')?.children.length)`, 15000, 'react root')
}
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(`${tmpDir}/${name}`, Buffer.from(s.data, 'base64'))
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
  await send('DOM.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Network.setCookie', { name: 'musicx_session', value: TOKEN, url: BASE, path: '/', httpOnly: true, sameSite: 'Lax' })
  await send('Network.clearBrowserCache')

  // 1) Immersive add-to-playlist + pre-existing membership + stable playlist order
  await goto(`/playlists/${listA.id}`)
  await waitFor(`document.querySelectorAll('button[aria-label^="播放 "]').length > 0`, 20000, 'playlist track')
  await evalJS(`document.querySelector('button[aria-label^="播放 "]').click()`)
  await waitFor(`Boolean(document.querySelector('button[aria-label="进入沉浸播放"]'))`, 15000, 'player bar')
  await evalJS(`document.querySelector('button[aria-label="进入沉浸播放"]').click()`)
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="沉浸播放"]'))`, 10000, 'immersive')
  await clickButtonText('添加到歌单', `document.querySelector('[role="dialog"][aria-label="沉浸播放"]')`)
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="添加到歌单"]'))`, 10000, 'picker modal')
  await waitFor(`document.querySelector('[role="dialog"][aria-label="添加到歌单"]').innerText.includes(${JSON.stringify(listA.name)})`, 10000, 'picker playlists')

  const pickerState = await evalJS(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="添加到歌单"]')
    const names = [...modal.querySelectorAll('button')].map((b) => b.querySelector('.truncate')?.textContent?.trim()).filter(Boolean)
    const chips = Object.fromEntries([...modal.querySelectorAll('button')].map((b) => [b.querySelector('.truncate')?.textContent?.trim(), b.querySelector('.chip')?.textContent?.trim()]))
    const rect = modal.getBoundingClientRect()
    const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 20)
    return { names, chips, modalOnTop: modal.contains(topEl) }
  })()`)
  console.log('picker initial:', JSON.stringify(pickerState))
  if (!pickerState.modalOnTop) throw new Error('picker modal is not above immersive view')
  if (!pickerState.chips[listA.name]?.includes('已添加')) throw new Error('existing playlist should show 已添加')
  if (!pickerState.chips[listB.name]?.includes('添加')) throw new Error('non-member playlist should show 添加')
  const orderBefore = pickerState.names.filter((n) => n.startsWith('临时测'))
  if (orderBefore[0] !== listB.name || orderBefore[1] !== listA.name) throw new Error(`unexpected picker order: ${JSON.stringify(orderBefore)}`)

  // Click add on listB
  await evalJS(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="添加到歌单"]')
    const btn = [...modal.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(listB.name)}))
    btn.click()
  })()`)
  await waitFor(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="添加到歌单"]')
    const btn = [...modal.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(listB.name)}))
    return btn && btn.querySelector('.chip')?.textContent.includes('已添加')
  })()`, 10000, 'added chip on B')
  await sleep(400)
  const pickerAfter = await evalJS(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="添加到歌单"]')
    const names = [...modal.querySelectorAll('button')].map((b) => b.querySelector('.truncate')?.textContent?.trim()).filter(Boolean).filter((n) => n.startsWith('临时测'))
    const chips = Object.fromEntries([...modal.querySelectorAll('button')].map((b) => [b.querySelector('.truncate')?.textContent?.trim(), b.querySelector('.chip')?.textContent?.trim()]))
    return { names, chips, immersiveStillOpen: Boolean(document.querySelector('[role="dialog"][aria-label="沉浸播放"]')) }
  })()`)
  console.log('picker after add:', JSON.stringify(pickerAfter))
  if (pickerAfter.names[0] !== orderBefore[0] || pickerAfter.names[1] !== orderBefore[1]) throw new Error(`playlist order changed after add: ${JSON.stringify(pickerAfter.names)}`)
  if (!pickerAfter.chips[listB.name]?.includes('已添加')) throw new Error('B should show 已添加 after add')
  await shot('verify-feature-immersive-picker.png')

  // close picker, verify immersive stays, then close immersive
  await evalJS(`document.querySelector('[role="dialog"][aria-label="添加到歌单"] button[aria-label="关闭"]').click()`)
  await sleep(250)
  const immersiveOpenAfterClose = await evalJS(`Boolean(document.querySelector('[role="dialog"][aria-label="沉浸播放"]'))`)
  console.log('immersive still open after picker close:', immersiveOpenAfterClose)
  if (!immersiveOpenAfterClose) throw new Error('closing picker should keep immersive open')
  await evalJS(`document.querySelector('button[aria-label="退出沉浸播放"]').click()`)
  await sleep(300)

  // 2) Queue panel locate current track floating button
  await goto('/songs')
  await waitFor(`document.querySelectorAll('button[aria-label^="播放 "]').length > 0`, 20000, 'songs rows')
  await clickButtonText('播放全部')
  await waitFor(`Boolean(document.querySelector('button[aria-label="播放队列"]'))`, 15000, 'player bar queue button')
  await evalJS(`document.querySelector('button[aria-label="播放队列"]').click()`)
  await waitFor(`Boolean(document.querySelector('aside button[aria-label="定位当前播放歌曲"]'))`, 10000, 'locate floating button')
  const queueInfoBefore = await evalJS(`(() => {
    const asides = [...document.querySelectorAll('aside')]
    const aside = asides.find((a) => a.querySelector('button[aria-label="定位当前播放歌曲"]')) || asides.find((a) => a.querySelector('button[aria-label="关闭播放队列"]'))
    const btn = aside?.querySelector('button[aria-label="定位当前播放歌曲"]')
    if (!aside || !btn) return { error: 'missing', asides: asides.length, asideText: aside?.innerText?.slice(0, 200) }
    const scroller = aside.querySelector('.overflow-y-auto')
    scroller.scrollTop = scroller.scrollHeight
    const br = btn.getBoundingClientRect()
    const pb = [...document.querySelectorAll('div')].find((d) => d.className.includes('fixed') && d.className.includes('bottom-0') && d.className.includes('z-40'))
    const pr = pb?.getBoundingClientRect()
    const topEl = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
    return { scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight, buttonVisible: btn.contains(topEl), topElTag: topEl?.tagName, topElText: topEl?.textContent?.slice(0, 50), buttonBottom: br.bottom, playerTop: pr?.top ?? null }
  })()`)
  console.log('queue before locate:', JSON.stringify(queueInfoBefore))
  if (!queueInfoBefore.buttonVisible) throw new Error('locate button is covered')
  await evalJS(`document.querySelector('aside button[aria-label="定位当前播放歌曲"]').click()`)
  await sleep(900)
  const queueInfoAfter = await evalJS(`(() => {
    const aside = [...document.querySelectorAll('aside')].find((a) => a.querySelector('button[aria-label="关闭播放队列"]'))
    if (!aside) return { error: 'queue aside missing' }
    const scroller = aside.querySelector('.overflow-y-auto')
    const rows = [...aside.querySelectorAll('.group.flex')]
    const currentRow = rows.find((r) => r.querySelector('.eq-bar') || r.querySelector('.text-amber-300'))
    const cr = currentRow?.getBoundingClientRect()
    const sr = scroller.getBoundingClientRect()
    return { rows: rows.length, currentRowText: currentRow?.innerText?.slice(0, 80), currentRect: cr ? { top: cr.top, bottom: cr.bottom } : null, scrollTop: scroller.scrollTop, currentVisible: Boolean(cr && cr.top >= sr.top - 2 && cr.bottom <= sr.bottom + 2), currentTop: cr?.top, scrollerTop: sr.top, scrollerBottom: sr.bottom }
  })()`)
  console.log('queue after locate:', JSON.stringify(queueInfoAfter))
  if (!queueInfoAfter.currentVisible || queueInfoAfter.scrollTop >= queueInfoBefore.scrollTop) throw new Error('locate button did not scroll to current track')
  await shot('verify-feature-queue-locate.png')

  // 3) Admin users: create with avatar, edit avatar; libraries: ordinary-user toggle
  await goto('/settings/libraries')
  await waitFor(`Boolean(document.querySelector(${LIB_CB}))`, 15000, 'libraries page')
  const libBefore = await evalJS(`(() => {
    const cb = document.querySelector(${LIB_CB})
    const row = cb.closest('.flex.flex-col')
    return { disabled: cb.disabled, checked: cb.checked, text: row?.innerText }
  })()`)
  console.log('library before user create:', JSON.stringify(libBefore))

  await goto('/settings/users')
  await waitFor(`Boolean(document.querySelector('button') && [...document.querySelectorAll('button')].some((b) => b.textContent.includes('新建用户')))`, 15000, 'users page')
  await clickButtonText('新建用户')
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="新建用户"]'))`, 10000, 'create user modal')
  await evalJS(`(() => {
    const setValue = (el, v) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const modal = document.querySelector('[role="dialog"][aria-label="新建用户"]')
    setValue(modal.querySelector('input[placeholder="例如：alice"]'), 'tmpitest')
    setValue(modal.querySelector('input[placeholder="显示名称"]'), '临时测试')
    setValue(modal.querySelector('input[type="password"]'), 'tmpitest123')
  })()`)
  // upload avatar through file input
  const fileObj = await send('Runtime.evaluate', { expression: `document.querySelector('[role="dialog"][aria-label="新建用户"] input[type="file"]')`, returnByValue: false })
  if (!fileObj.result?.objectId) throw new Error('avatar file input not found')
  await send('DOM.setFileInputFiles', { files: [avatarFile], objectId: fileObj.result.objectId })
  await waitFor(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label="新建用户"]')
    const img = modal?.querySelector('img')
    return Boolean(img && img.src.startsWith('data:image/'))
  })()`, 10000, 'avatar preview in create modal')
  await shot('verify-feature-user-create-avatar.png')
  await clickButtonText('创建用户', `document.querySelector('[role="dialog"][aria-label="新建用户"]')`)
  await waitFor(`!document.querySelector('[role="dialog"][aria-label="新建用户"]')`, 10000, 'create modal close')
  await waitFor(`(() => {
    const cards = [...document.querySelectorAll('.card')]
    const card = cards.find((c) => c.textContent.includes('@tmpitest'))
    return Boolean(card && card.querySelector('img[alt*="临时测试"]'))
  })()`, 10000, 'created user card with avatar')
  console.log('created temp user with avatar')

  // edit user: existing avatar preview, restore default then re-upload and save
  await evalJS(`(() => {
    const card = [...document.querySelectorAll('.card')].find((c) => c.textContent.includes('@tmpitest'))
    const btn = [...card.querySelectorAll('button')].find((b) => b.textContent.includes('编辑'))
    btn.click()
  })()`)
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label*="编辑用户"]'))`, 10000, 'edit user modal')
  const editInitial = await evalJS(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label*="编辑用户"]')
    const img = modal.querySelector('img')
    return Boolean(img && img.src.startsWith('data:image/'))
  })()`)
  console.log('edit modal shows existing avatar:', editInitial)
  if (!editInitial) throw new Error('edit modal should preview existing avatar')
  await clickButtonText('恢复默认头像', `document.querySelector('[role="dialog"][aria-label*="编辑用户"]')`)
  await waitFor(`!document.querySelector('[role="dialog"][aria-label*="编辑用户"] img[src^="data:image/"]')`, 5000, 'avatar reset preview')
  const fileObj2 = await send('Runtime.evaluate', { expression: `document.querySelector('[role="dialog"][aria-label*="编辑用户"] input[type="file"]')`, returnByValue: false })
  await send('DOM.setFileInputFiles', { files: [avatarFile], objectId: fileObj2.result.objectId })
  await waitFor(`(() => {
    const modal = document.querySelector('[role="dialog"][aria-label*="编辑用户"]')
    const img = modal?.querySelector('img')
    return Boolean(img && img.src.startsWith('data:image/'))
  })()`, 10000, 'avatar re-upload in edit modal')
  await clickButtonText('保存修改', `document.querySelector('[role="dialog"][aria-label*="编辑用户"]')`)
  await waitFor(`!document.querySelector('[role="dialog"][aria-label*="编辑用户"]')`, 10000, 'edit modal close')
  console.log('edited temp user avatar saved')

  // libraries checkbox now enabled and toggles grants
  await goto('/settings/libraries')
  await waitFor(`(() => {
    const cb = document.querySelector(${LIB_CB})
    return Boolean(cb && !cb.disabled)
  })()`, 15000, 'library checkbox enabled with ordinary user')
  await evalJS(`document.querySelector(${LIB_CB}).click()`)
  await waitFor(`document.querySelector(${LIB_CB}).checked`, 10000, 'library checkbox checked')
  await sleep(400)
  const libAfterGrant = await evalJS(`(() => {
    const cb = document.querySelector(${LIB_CB})
    return { checked: cb.checked, text: cb.closest('.flex.flex-col')?.innerText }
  })()`)
  console.log('library after grant:', JSON.stringify(libAfterGrant))
  if (!libAfterGrant.text.includes('已单独授权全部 1 位普通用户')) throw new Error('library grant text mismatch')
  await shot('verify-feature-library-grant.png')
  await evalJS(`document.querySelector(${LIB_CB}).click()`)
  await waitFor(`!document.querySelector(${LIB_CB}).checked`, 10000, 'library checkbox unchecked')
  await sleep(300)
  console.log('library grant toggled off')

  await send('Browser.close').catch(() => {})
} finally {
  try { ws?.close() } catch {}
  chrome.kill()
  await sleep(500)
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  // cleanup temporary playlists
  for (const p of [listA, listB]) {
    try { await api('DELETE', `/playlists/${p.id}`) } catch (e) { console.error('playlist cleanup failed', e.message) }
  }
  const after = await api('GET', '/playlists?page_size=200')
  console.log('playlist count restored:', playlistsBefore.total, '->', after.total)
  console.log('TEMP_USERS tmpitest')
}
