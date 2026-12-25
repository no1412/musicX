import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { APP_BASE as BASE, CHROME, RUNTIME_DIR, TOKEN } from './skill_env.mjs'

const PROFILE = path.join(RUNTIME_DIR, 'chrome-verify-profile')
const PORT = Number(process.env.MX_CDP_PORT || 9334)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.rmSync(PROFILE, { recursive: true, force: true })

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
    if (res.exceptionDetails) return undefined
    return res.result?.value
  } catch {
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
  await waitFor(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(urlPath)}`, 15000, `navigate ${urlPath}`)
  await waitFor(`Boolean(document.querySelector('#root')?.children.length)`, 15000, 'react root')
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
  await send('Network.setCookie', { name: 'musicx_session', value: TOKEN, url: BASE, path: '/', httpOnly: true, sameSite: 'Lax' })
  await send('Network.clearBrowserCache')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('musicx:theme','light') } catch (e) {}` })

  // 1) Immersive player auto-hide then pointer move reveals controls/cursor
  await goto('/songs')
  await waitFor(`document.querySelectorAll('button[aria-label^="播放 "]').length > 0`, 20000, 'play buttons')
  await evalJS(`document.querySelector('button[aria-label^="播放 "]').click()`)
  await waitFor(`Boolean(document.querySelector('button[aria-label="进入沉浸播放"]'))`, 15000, 'player bar')
  await evalJS(`document.querySelector('button[aria-label="进入沉浸播放"]').click()`)
  await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="沉浸播放"]'))`, 10000, 'immersive dialog')
  await sleep(3600)
  const hiddenState = await evalJS(`(() => {
    const d = document.querySelector('[role="dialog"][aria-label="沉浸播放"]')
    const b = d.querySelector('button[aria-label="进入页面全屏"], button[aria-label="退出页面全屏"]')
    return { dialogCursorNone: d.className.includes('cursor-none'), buttonOpacity0: b.className.includes('opacity-0'), buttonOpacity100: b.className.includes('opacity-100') }
  })()`)
  console.log('after idle:', JSON.stringify(hiddenState))
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 500 })
  await sleep(250)
  const shownState = await evalJS(`(() => {
    const d = document.querySelector('[role="dialog"][aria-label="沉浸播放"]')
    const b = d.querySelector('button[aria-label="进入页面全屏"], button[aria-label="退出页面全屏"]')
    return { dialogCursorNone: d.className.includes('cursor-none'), buttonOpacity0: b.className.includes('opacity-0'), buttonOpacity100: b.className.includes('opacity-100') }
  })()`)
  console.log('after move:', JSON.stringify(shownState))
  // close immersive
  await evalJS(`document.querySelector('button[aria-label="退出沉浸播放"]').click()`)
  await sleep(300)

  // 2) Light theme track row hover
  await goto('/songs')
  await waitFor(`document.querySelectorAll('button[aria-label^="播放 "]').length > 0`, 20000, 'songs rows')
  const rect = await evalJS(`(() => {
    const row = document.querySelector('button[aria-label^="播放 "]').closest('.group.grid')
    const r = row.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, bg: getComputedStyle(row).backgroundColor }
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 })
  await sleep(200)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(rect.x), y: Math.round(rect.y) })
  await sleep(350)
  const hoverBg = await evalJS(`getComputedStyle(document.querySelector('button[aria-label^="播放 "]').closest('.group.grid')).backgroundColor`)
  const titleColor = await evalJS(`getComputedStyle(document.querySelector('button[aria-label^="播放 "]').closest('.group.grid').querySelector('a[href^="/songs/"] .truncate, a[href^="/songs/"].block.truncate')).color`)
  console.log('row rect:', JSON.stringify(rect), 'hoverBg:', hoverBg, 'titleColor:', titleColor)
  const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(path.join(RUNTIME_DIR, 'light-songs-hover.png'), Buffer.from(shot.data, 'base64'))
  console.log('saved light-songs-hover.png')

  await send('Browser.close').catch(() => {})
} finally {
  try { ws?.close() } catch {}
  chrome.kill()
  await sleep(500)
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
