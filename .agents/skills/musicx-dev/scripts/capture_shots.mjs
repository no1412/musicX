import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { APP_BASE as BASE, CHROME, RUNTIME_DIR, SCREENSHOT_DIR as OUT, TOKEN } from './skill_env.mjs'

const PROFILE = path.join(RUNTIME_DIR, 'chrome-shot-profile')
const PORT = Number(process.env.MX_CDP_PORT || 9333)
const VIEWPORT = { width: 1440, height: 900 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
fs.mkdirSync(OUT, { recursive: true })
fs.rmSync(PROFILE, { recursive: true, force: true })

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-extensions',
    '--mute-audio',
    `--remote-debugging-port=${PORT}`,
    '--remote-allow-origins=*',
    `--user-data-dir=${PROFILE}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--force-device-scale-factor=1',
    '--lang=zh-CN',
    'about:blank',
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

async function imagesReady() {
  await waitFor(
    `Array.from(document.images).filter(i => i.src && i.getAttribute('loading') !== 'lazy').every(i => i.complete && i.naturalWidth > 0)`,
    10000,
    'images ready',
  ).catch(() => {})
  await sleep(450)
}

async function goto(urlPath) {
  await send('Page.navigate', { url: `${BASE}${urlPath}` })
  await sleep(300)
  await waitFor(`document.readyState === 'complete' && location.pathname === ${JSON.stringify(urlPath)}`, 15000, `navigate ${urlPath}`)
  await waitFor(`Boolean(document.querySelector('#root')?.children.length)`, 15000, 'react root')
}

async function shot(name) {
  const res = await send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
  })
  const buf = Buffer.from(res.data, 'base64')
  const file = path.join(OUT, `${name}.png`)
  fs.writeFileSync(file, buf)
  console.log(`saved ${name}.png (${(buf.length / 1024).toFixed(1)} KB)`)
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
  if (!target) throw new Error('chrome devtools target not found')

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
  await send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Network.setCookie', {
    name: 'musicx_session',
    value: TOKEN,
    url: BASE,
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
  })
  await send('Network.clearBrowserCache')

  // 1. Home / continue listening
  await goto('/')
  await waitFor(`document.body.innerText.includes('继续收听') && document.body.innerText.includes('最近添加')`, 20000, 'home content')
  await waitFor(`(() => { const b = document.querySelector('[aria-label="向后查看继续收听"]'); return b && !b.disabled })()`, 8000, 'home scroll arrow')
  await imagesReady()
  await evalJS(`document.querySelector('[aria-label="向后查看继续收听"]')?.click()`)
  await waitFor(
    `(() => { const b = document.querySelector('[aria-label="向后查看继续收听"]'); const s = b?.closest('section')?.querySelector('.overflow-x-auto'); return s && s.scrollLeft > 50 })()`,
    4000,
    'home scrolled',
  ).catch(() => {})
  await sleep(700)
  await shot('home')

  // 2. Rankings
  await goto('/rankings')
  await waitFor(`document.body.innerText.includes('听歌排行') && document.querySelectorAll('[aria-label^="第 "]').length >= 10`, 20000, 'rankings content')
  await imagesReady()
  await shot('rankings')

  // 3. Artists with hovered play button
  await goto('/artists')
  await waitFor(`document.body.innerText.includes('全部歌手') || document.querySelectorAll('button[aria-label^="播放歌手"]').length > 0`, 20000, 'artists content')
  await waitFor(`document.querySelectorAll('button[aria-label^="播放歌手"]').length > 0`, 12000, 'artist cards')
  await imagesReady()
  await evalJS(`window.scrollTo(0, 0)`)
  await sleep(300)
  const rect = await evalJS(`(() => { const b = document.querySelector('button[aria-label^="播放歌手"]'); const c = b?.closest('.group'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } })()`)
  if (!rect) throw new Error('artist card rect not found')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 })
  await sleep(100)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(rect.x), y: Math.round(rect.y) })
  await sleep(700)
  await shot('artists')

  // 4. Unified settings (account + avatar)
  await goto('/settings')
  await waitFor(`document.body.innerText.includes('用户头像') && document.body.innerText.includes('上传头像') && document.body.innerText.includes('媒体库与扫描')`, 20000, 'settings content')
  await evalJS(`window.scrollTo(0, 0)`)
  await sleep(500)
  await shot('settings')

  // 5. Settings -> libraries list with inline controls
  await goto('/settings/libraries')
  await waitFor(`document.querySelectorAll('input[aria-label^="媒体库名称"]').length >= 1`, 20000, 'libraries rows')
  // 等待媒体库列表加载完成，避免截到骨架屏
  await waitFor(`!document.body.innerText.includes('正在加载媒体库')`, 8000, 'libraries loaded')
  await evalJS(`window.scrollTo(0, 0)`)
  await sleep(500)
  await shot('libraries')

  // 6. Settings -> users
  await goto('/settings/users')
  await waitFor(`document.body.innerText.includes('用户管理') && document.body.innerText.includes('新建用户') && !document.body.innerText.includes('正在加载用户')`, 20000, 'users content')
  await evalJS(`window.scrollTo(0, 0)`)
  await sleep(500)
  await shot('users')

  await send('Browser.close').catch(() => {})
} finally {
  try {
    ws?.close()
  } catch {}
  chrome.kill()
  await sleep(500)
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
}
