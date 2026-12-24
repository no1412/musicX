import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const RUNTIME_DIR = path.join(SKILL_DIR, 'runtime')

const envFile = path.join(SKILL_DIR, 'local.env')
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
    const idx = trimmed.indexOf('=')
    const key = trimmed.slice(0, idx).trim()
    const value = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')
    if (process.env[key] === undefined) process.env[key] = value
  }
}

export const REPO_DIR = path.resolve(SKILL_DIR, '../../..')
export const TOKEN_FILE = path.join(RUNTIME_DIR, 'live_token.txt')
export const TOKEN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : ''
export const APP_BASE = (process.env.MX_APP_BASE || 'http://192.168.1.12:8008').replace(/\/$/, '')
export const API_BASE = (process.env.MX_API_BASE || `${APP_BASE}/api/v1`).replace(/\/$/, '')
export const CHROME = process.env.MX_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
export const SCREENSHOT_DIR = process.env.MX_SCREENSHOT_DIR || path.join(REPO_DIR, 'docs/screenshots')
export const SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
