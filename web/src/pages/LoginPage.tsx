import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Eye, EyeOff, Music2 } from 'lucide-react'
import { errorMessage, post } from '../lib/api'
import { useAuthStatus, useMe } from '../hooks/useAuth'
import { FullScreenLoader, Spinner } from '../components/ui'

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-amber-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -right-32 h-[560px] w-[560px] rounded-full bg-rose-600/15 blur-3xl" />
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-[360px] w-[360px] -translate-x-1/2 rounded-full bg-orange-500/10 blur-3xl" />
      <div className="relative w-full max-w-md animate-slide-up">{children}</div>
    </div>
  )
}

function Brand() {
  return (
    <div className="mb-7 flex flex-col items-center text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-glow">
        <Music2 size={26} className="text-on-accent" strokeWidth={2.6} />
      </div>
      <h1 className="text-2xl font-extrabold tracking-tight text-cream">MusicX</h1>
      <p className="mt-1.5 text-sm text-mute">自托管音乐库 · 随时随地听你的歌</p>
    </div>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const status = useAuthStatus()
  const me = useMe()

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')

  const mutation = useMutation({
    mutationFn: (payload: { username: string; password: string; display_name?: string }) =>
      mode === 'login'
        ? post<{ user: unknown }>('/auth/login', { username: payload.username, password: payload.password })
        : post<{ user: unknown }>('/auth/register', payload),
    onSuccess: async () => {
      setError('')
      await qc.invalidateQueries({ queryKey: ['auth', 'status'] })
      await qc.invalidateQueries({ queryKey: ['me'] })
      navigate('/', { replace: true })
    },
    onError: (err) => setError(errorMessage(err)),
  })

  if (status.isLoading || me.isLoading) return <FullScreenLoader />
  if (status.data?.setup_required) return <Navigate to="/setup" replace />
  if (me.data) return <Navigate to="/" replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const name = username.trim()
    if (!name || !password) {
      setError('请输入用户名和密码')
      return
    }
    if (mode === 'register' && password.length < 8) {
      setError('密码至少需要 8 位')
      return
    }
    setError('')
    mutation.mutate({ username: name, password, display_name: displayName.trim() || undefined })
  }

  const switchMode = (next: 'login' | 'register') => {
    setMode(next)
    setError('')
  }

  return (
    <AuthShell>
      <Brand />
      <div className="rounded-3xl border border-ink-700/70 bg-ink-850/85 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <h2 className="text-lg font-bold text-cream">{mode === 'login' ? '登录你的账号' : '注册新账号'}</h2>
        <p className="mt-1 text-sm text-mute">
          {mode === 'login' ? '继续聆听你的音乐收藏与歌单' : '注册后即可使用管理员开放的媒体库'}
        </p>

        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <label className="block">
            <span className="label">用户名</span>
            <input
              className="input"
              value={username}
              autoComplete="username"
              autoFocus
              placeholder="输入用户名"
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>

          {mode === 'register' ? (
            <label className="block">
              <span className="label">昵称（可选）</span>
              <input
                className="input"
                value={displayName}
                maxLength={40}
                placeholder="展示给其他成员的名字"
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>
          ) : null}

          <label className="block">
            <span className="label">密码</span>
            <div className="relative">
              <input
                className="input pr-11"
                type={showPw ? 'text' : 'password'}
                value={password}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'register' ? '至少 8 位' : '输入密码'}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? '隐藏密码' : '显示密码'}
                tabIndex={-1}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200" role="alert">
              <AlertCircle size={16} className="mt-0.5 flex-none" />
              <span>{error}</span>
            </div>
          ) : null}

          <button type="submit" className="btn-primary w-full py-3" disabled={mutation.isPending}>
            {mutation.isPending ? <Spinner className="h-4 w-4" /> : null}
            {mode === 'login' ? '登录' : '注册并登录'}
          </button>
        </form>

        <div className="mt-5 text-center text-sm text-mute">
          {status.data?.registration_open ? (
            mode === 'login' ? (
              <button type="button" className="text-amber-300 transition hover:text-amber-200" onClick={() => switchMode('register')}>
                没有账号？注册一个
              </button>
            ) : (
              <button type="button" className="text-amber-300 transition hover:text-amber-200" onClick={() => switchMode('login')}>
                已有账号？返回登录
              </button>
            )
          ) : (
            <span>账号由管理员创建并分配媒体库权限</span>
          )}
        </div>
      </div>
      <p className="mt-6 text-center text-xs text-mute/70">
        MusicX 仅索引与播放你自己的音乐文件 · <Link to="/login" className="hover:text-sand">自托管服务</Link>
      </p>
    </AuthShell>
  )
}

export function SetupPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const status = useAuthStatus()
  const me = useMe()

  const [username, setUsername] = useState('admin')
  const [displayName, setDisplayName] = useState('管理员')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')

  const mutation = useMutation({
    mutationFn: (payload: { username: string; display_name: string; password: string }) => post<{ user: unknown }>('/auth/setup', payload),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['auth', 'status'] })
      await qc.invalidateQueries({ queryKey: ['me'] })
      navigate('/', { replace: true })
    },
    onError: (err) => setError(errorMessage(err)),
  })

  if (status.isLoading || me.isLoading) return <FullScreenLoader />
  if (status.data && !status.data.setup_required) return <Navigate to={me.data ? '/' : '/login'} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const name = username.trim()
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,31}$/.test(name)) {
      setError('用户名需为 3-32 位字母、数字、下划线、点或短横线，且以字母或数字开头')
      return
    }
    if (password.length < 8) {
      setError('密码至少需要 8 位')
      return
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致')
      return
    }
    setError('')
    mutation.mutate({ username: name, display_name: displayName.trim(), password })
  }

  return (
    <AuthShell>
      <Brand />
      <div className="rounded-3xl border border-ink-700/70 bg-ink-850/85 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="mb-1 inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          首次启动
        </div>
        <h2 className="text-lg font-bold text-cream">创建管理员账号</h2>
        <p className="mt-1 text-sm leading-relaxed text-mute">
          这是第一次运行 MusicX。创建的管理员账号可以添加媒体目录、扫描音乐、创建用户并分配媒体库权限。
        </p>

        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <label className="block">
            <span className="label">管理员用户名</span>
            <input className="input" value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">昵称</span>
            <input className="input" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">密码</span>
            <div className="relative">
              <input
                className="input pr-11"
                type={showPw ? 'text' : 'password'}
                value={password}
                autoComplete="new-password"
                placeholder="至少 8 位"
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="icon-btn absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? '隐藏密码' : '显示密码'}
                tabIndex={-1}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>
          <label className="block">
            <span className="label">确认密码</span>
            <input
              className="input"
              type={showPw ? 'text' : 'password'}
              value={confirm}
              autoComplete="new-password"
              placeholder="再次输入密码"
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200" role="alert">
              <AlertCircle size={16} className="mt-0.5 flex-none" />
              <span>{error}</span>
            </div>
          ) : null}

          <button type="submit" className="btn-primary w-full py-3" disabled={mutation.isPending}>
            {mutation.isPending ? <Spinner className="h-4 w-4" /> : null}
            创建管理员并进入 MusicX
          </button>
        </form>
      </div>
    </AuthShell>
  )
}
