export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

interface ApiOptions extends Omit<RequestInit, 'body'> {
  json?: unknown
  body?: BodyInit | null
}

/**
 * Thin fetch wrapper for /api/v1. Adds the CSRF guard header on mutating
 * requests, parses the unified error envelope, and broadcasts 401s so the
 * app can return to the login screen.
 */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { json, headers: rawHeaders, ...rest } = options
  const method = (rest.method ?? (json !== undefined ? 'POST' : 'GET')).toUpperCase()
  const headers = new Headers(rawHeaders)
  if (json !== undefined) headers.set('Content-Type', 'application/json')
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-Requested-With', 'MusicX')

  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      ...rest,
      method,
      headers,
      credentials: 'same-origin',
      body: json !== undefined ? JSON.stringify(json) : options.body,
    })
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new ApiError(0, 'network', '无法连接服务器，请检查网络或稍后重试')
  }

  if (res.status === 204) return undefined as T

  const contentType = res.headers.get('content-type') ?? ''
  let data: unknown = null
  if (contentType.includes('application/json')) {
    try {
      data = await res.json()
    } catch {
      data = null
    }
  }

  if (!res.ok) {
    const envelope = (data as { error?: { code?: string; message?: string } } | null)?.error
    const error = new ApiError(
      res.status,
      envelope?.code ?? 'error',
      envelope?.message ?? `请求失败（${res.status}）`,
    )
    // A 401 from /me is the normal "not signed in" probe handled by useMe();
    // broadcasting it would invalidate ['me'] and loop forever on the login/setup pages.
    if (res.status === 401 && !path.startsWith('/auth/') && path !== '/me') {
      window.dispatchEvent(new Event('musicx:unauthorized'))
    }
    throw error
  }
  return data as T
}

export const get = <T>(path: string, signal?: AbortSignal) => api<T>(path, { method: 'GET', signal })
export const post = <T>(path: string, json?: unknown) => api<T>(path, { method: 'POST', json })
export const put = <T>(path: string, json?: unknown) => api<T>(path, { method: 'PUT', json })
export const patch = <T>(path: string, json?: unknown) => api<T>(path, { method: 'PATCH', json })
export const del = <T>(path: string, json?: unknown) => api<T>(path, { method: 'DELETE', json })

export type QueryValue = string | number | boolean | undefined | null

/** Builds a query string, skipping empty values. */
export function qs(params: Record<string, QueryValue>): string {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    sp.set(key, String(value))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

/** Formats an error thrown by api() into a user-facing message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return '操作失败，请稍后重试'
}
