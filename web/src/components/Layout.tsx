import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  DatabaseBackup,
  Disc3,
  Heart,
  History,
  Home,
  Library,
  ListMusic,
  LogOut,
  Menu,
  Mic,
  Music2,
  Palette,
  Search,
  Settings,
  UserCog,
  X,
  type LucideIcon,
} from 'lucide-react'
import { errorMessage, post } from '../lib/api'
import { THEMES } from '../lib/theme'
import type { User } from '../lib/types'
import { useCurrentUser } from '../hooks/useAuth'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { PlayerBar } from './PlayerBar'
import { LyricsPanel } from './LyricsPanel'
import { QueuePanel } from './QueuePanel'
import { PlaylistPicker } from './PlaylistPicker'
import { ImmersivePlayer } from './ImmersivePlayer'
import { Toasts } from './ui'

interface NavItemDef {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

const BROWSE_NAV: NavItemDef[] = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/songs', label: '全部歌曲', icon: Music2 },
  { to: '/albums', label: '专辑', icon: Disc3 },
  { to: '/artists', label: '歌手', icon: Mic },
  { to: '/playlists', label: '歌单', icon: ListMusic },
  { to: '/favorites', label: '我的收藏', icon: Heart },
  { to: '/history', label: '最近播放', icon: History },
]

const ADMIN_NAV: NavItemDef[] = [
  { to: '/admin/libraries', label: '媒体库与扫描', icon: Library },
  { to: '/admin/users', label: '用户管理', icon: UserCog },
  { to: '/admin/backups', label: '数据备份', icon: DatabaseBackup },
]

function NavItem({ item }: { item: NavItemDef }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
          isActive
            ? 'bg-gradient-to-r from-amber-500/20 via-orange-500/10 to-transparent text-amber-100 shadow-[inset_2px_0_0_0_rgb(var(--c-amber-400))]'
            : 'text-sand/80 hover:bg-ink-800/70 hover:text-cream'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={18} className={isActive ? 'text-amber-400' : 'text-mute'} />
          {item.label}
        </>
      )}
    </NavLink>
  )
}

function SidebarContent({ user, onLogout, loggingOut }: { user: User; onLogout: () => void; loggingOut: boolean }) {
  const setSidebarOpen = useUI((s) => s.setSidebarOpen)
  const initial = (user.display_name || user.username).trim().slice(0, 1).toUpperCase()
  return (
    <div className="flex h-full flex-col">
      <Link to="/" className="flex items-center gap-3 px-5 pb-5 pt-6" onClick={() => setSidebarOpen(false)}>
        <div className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-glow">
          <Music2 size={19} className="text-on-accent" strokeWidth={2.6} />
        </div>
        <div>
          <div className="text-base font-extrabold tracking-tight text-cream">MusicX</div>
          <div className="text-[11px] text-mute">自托管音乐库</div>
        </div>
      </Link>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="px-3 pb-2 pt-2 text-[11px] font-semibold uppercase tracking-wider text-mute/70">浏览</div>
        <div className="space-y-1">
          {BROWSE_NAV.map((item) => (
            <div key={item.to} onClick={() => setSidebarOpen(false)}>
              <NavItem item={item} />
            </div>
          ))}
        </div>
        {user.role === 'admin' ? (
          <>
            <div className="px-3 pb-2 pt-5 text-[11px] font-semibold uppercase tracking-wider text-mute/70">管理</div>
            <div className="space-y-1">
              {ADMIN_NAV.map((item) => (
                <div key={item.to} onClick={() => setSidebarOpen(false)}>
                  <NavItem item={item} />
                </div>
              ))}
            </div>
            <div className="px-3 pb-2 pt-5 text-[11px] font-semibold uppercase tracking-wider text-mute/70">系统</div>
            <div className="space-y-1">
              <div onClick={() => setSidebarOpen(false)}>
                <NavItem item={{ to: '/settings', label: '账户与播放设置', icon: Settings }} />
              </div>
            </div>
          </>
        ) : null}
      </nav>

      <div className="border-t border-ink-800 p-3">
        <div className="flex items-center gap-2.5 rounded-xl px-2 py-2">
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gradient-to-br from-ink-600 to-ink-700 text-sm font-bold text-amber-200">
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-cream">{user.display_name}</div>
            <div className="truncate text-[11px] text-mute">
              @{user.username} · {user.role === 'admin' ? '管理员' : '普通用户'}
            </div>
          </div>
        </div>
        <div className="mt-1 flex gap-1">
          <Link to="/settings" onClick={() => setSidebarOpen(false)} className="btn-ghost flex-1 px-2.5 text-xs">
            <Settings size={15} />
            设置
          </Link>
          <button type="button" onClick={onLogout} disabled={loggingOut} className="btn-ghost flex-1 px-2.5 text-xs hover:!text-rose-300">
            <LogOut size={15} />
            {loggingOut ? '退出中…' : '退出'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Topbar({ user }: { user: User }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const setSidebarOpen = useUI((s) => s.setSidebarOpen)
  const theme = useUI((s) => s.theme)
  const setTheme = useUI((s) => s.setTheme)
  const themeMenuRef = useRef<HTMLDetailsElement>(null)
  const [q, setQ] = useState('')
  const initial = (user.display_name || user.username).trim().slice(0, 1).toUpperCase()

  useEffect(() => {
    setQ(location.pathname === '/search' ? (params.get('q') ?? '') : '')
  }, [location.pathname, params])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const query = q.trim()
    if (query) navigate(`/search?q=${encodeURIComponent(query)}`)
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 flex-none items-center gap-2 border-b border-ink-800/80 bg-ink-900/80 px-4 backdrop-blur-xl md:gap-3 md:px-7 lg:px-9">
      <button type="button" className="icon-btn -ml-1 lg:hidden" onClick={() => setSidebarOpen(true)} aria-label="打开导航菜单">
        <Menu size={20} />
      </button>

      <form onSubmit={submit} className="relative min-w-0 flex-1 md:max-w-xl" role="search">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索歌曲、专辑、歌手…"
          className="input h-10 rounded-full border-ink-700/80 bg-ink-850/80 py-0 pl-10 pr-4 text-sm"
          aria-label="搜索"
        />
      </form>

      <div className="ml-auto flex flex-none items-center gap-1.5 md:gap-2">
        <details ref={themeMenuRef} className="relative">
          <summary
            className="icon-btn list-none cursor-pointer [&::-webkit-details-marker]:hidden"
            aria-label="切换主题"
            title="切换主题"
          >
            <Palette size={18} />
          </summary>
          <div className="absolute right-0 top-full z-30 mt-2 w-56 rounded-2xl border border-ink-700 bg-ink-850/95 p-1.5 shadow-2xl backdrop-blur-xl">
            <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-mute/70">界面主题</div>
            {THEMES.map((t) => {
              const active = theme === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTheme(t.id)
                    if (themeMenuRef.current) themeMenuRef.current.open = false
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${
                    active ? 'bg-ink-800 text-cream' : 'text-sand hover:bg-ink-800/70 hover:text-cream'
                  }`}
                >
                  <span
                    className="flex h-6 w-6 flex-none items-center justify-center rounded-full shadow-sm"
                    style={{ background: `linear-gradient(135deg, ${t.preview.accent}, ${t.preview.accent2})` }}
                  >
                    {active ? <Check size={13} style={{ color: t.preview.bg }} strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  {active ? <span className="flex-none text-[10px] font-medium text-amber-400">当前</span> : null}
                </button>
              )
            })}
            {location.pathname !== '/settings' ? (
              <Link
                to="/settings"
                onClick={() => {
                  if (themeMenuRef.current) themeMenuRef.current.open = false
                }}
                className="mt-1 block rounded-xl border-t border-ink-700/60 px-2.5 pb-1.5 pt-2.5 text-xs text-mute transition hover:text-cream"
              >
                前往账户与播放设置
              </Link>
            ) : null}
          </div>
        </details>

        {location.pathname !== '/settings' ? (
          <Link to="/settings" className="hidden items-center gap-2 rounded-full border border-ink-700/70 bg-ink-850/70 py-1 pl-1 pr-3.5 text-sm text-sand transition hover:border-ink-500 hover:text-cream sm:flex">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-amber-500/30 to-rose-500/20 text-xs font-bold text-amber-200">
              {initial}
            </span>
            <span className="max-w-[8rem] truncate">{user.display_name}</span>
          </Link>
        ) : null}
      </div>
    </header>
  )
}

export function Layout() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const toast = useUI((s) => s.toast)
  const sidebarOpen = useUI((s) => s.sidebarOpen)
  const setSidebarOpen = useUI((s) => s.setSidebarOpen)
  const location = useLocation()
  const user = useCurrentUser()
  const hasCurrent = usePlayer((s) => Boolean(s.current))
  const playerHasError = usePlayer((s) => Boolean(s.current && s.error))

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname, setSidebarOpen])

  const logout = useMutation({
    mutationFn: () => post<void>('/auth/logout'),
    onSuccess: () => {
      usePlayer.getState().stopAndClear()
      qc.clear()
      qc.setQueryData(['me'], null)
      navigate('/login', { replace: true })
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  if (!user) return null

  return (
    <div className="min-h-screen">
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-ink-800 bg-ink-950/70 backdrop-blur-xl transition-[padding] duration-200 lg:flex"
        style={{
          paddingBottom: hasCurrent ? `calc(${playerHasError ? 108 : 78}px + env(safe-area-inset-bottom))` : undefined,
        }}
      >
        <SidebarContent user={user} onLogout={() => logout.mutate()} loggingOut={logout.isPending} />
      </aside>

      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[270px] animate-slide-up flex-col border-r border-ink-700 bg-ink-900 shadow-2xl">
            <button
              type="button"
              className="icon-btn absolute right-3 top-5 z-10"
              onClick={() => setSidebarOpen(false)}
              aria-label="关闭导航菜单"
            >
              <X size={18} />
            </button>
            <SidebarContent user={user} onLogout={() => logout.mutate()} loggingOut={logout.isPending} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-h-screen flex-col lg:pl-60">
        <Topbar user={user} />
        <main className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-48 pt-6 md:px-7 md:pt-8 lg:px-9">
          <Outlet />
        </main>
      </div>

      <PlayerBar />
      <LyricsPanel />
      <QueuePanel />
      <PlaylistPicker />
      <ImmersivePlayer />
      <Toasts />
    </div>
  )
}
