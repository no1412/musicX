import { NavLink, Navigate, useLocation } from 'react-router-dom'
import { DatabaseBackup, Library, Settings, SlidersHorizontal, Users, type LucideIcon } from 'lucide-react'
import { useMe } from '../hooks/useAuth'
import { useScrollToTop } from '../hooks/useScroll'
import { PageLoader } from '../components/ui'
import { SettingsAccountPage } from './SettingsAccountPage'
import { AdminLibrariesPage } from './admin/AdminLibrariesPage'
import { AdminUsersPage } from './admin/AdminUsersPage'
import { AdminBackupsPage } from './admin/AdminBackupsPage'

type SettingsTabId = 'account' | 'libraries' | 'users' | 'backups'

interface SettingsTabDef {
  id: SettingsTabId
  label: string
  to: string
  icon: LucideIcon
  admin?: boolean
  end?: boolean
}

const SETTINGS_TABS: SettingsTabDef[] = [
  { id: 'account', label: '账户与播放', to: '/settings', icon: SlidersHorizontal, end: true },
  { id: 'libraries', label: '媒体库与扫描', to: '/settings/libraries', icon: Library, admin: true },
  { id: 'users', label: '用户管理', to: '/settings/users', icon: Users, admin: true },
  { id: 'backups', label: '数据备份', to: '/settings/backups', icon: DatabaseBackup, admin: true },
]

function settingsTabFromPath(pathname: string): SettingsTabId {
  if (pathname.startsWith('/settings/libraries')) return 'libraries'
  if (pathname.startsWith('/settings/users')) return 'users'
  if (pathname.startsWith('/settings/backups')) return 'backups'
  return 'account'
}

export function SettingsPage() {
  const location = useLocation()
  const { data, isLoading } = useMe()
  useScrollToTop()

  if (isLoading) return <PageLoader />
  if (!data) return null

  const isAdmin = data.user.role === 'admin'
  const active = settingsTabFromPath(location.pathname)
  if (active !== 'account' && !isAdmin) return <Navigate to="/settings" replace />

  const tabs = SETTINGS_TABS.filter((tab) => !tab.admin || isAdmin)

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5">
        <h1 className="page-title flex items-center gap-2.5">
          <Settings size={24} className="text-amber-400" />
          设置
        </h1>
        <p className="mt-1 text-sm text-mute">
          {isAdmin
            ? '集中管理账户资料、界面与播放偏好，以及媒体库扫描、用户管理和数据备份'
            : '管理你的个人资料、界面主题、播放与转码偏好'}
        </p>
      </div>

      <nav
        className="mb-6 flex gap-1.5 overflow-x-auto rounded-2xl border border-ink-700/70 bg-ink-850/70 p-1.5"
        aria-label="设置分类"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon
          return (
            <NavLink
              key={tab.id}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `inline-flex flex-none items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/10 text-amber-100 shadow-[inset_0_0_0_1px_rgb(var(--c-amber-500)/0.35)]'
                    : 'text-sand hover:bg-ink-800/70 hover:text-cream'
                }`
              }
            >
              <Icon size={16} />
              {tab.label}
            </NavLink>
          )
        })}
      </nav>

      {active === 'account' ? (
        <SettingsAccountPage />
      ) : active === 'libraries' ? (
        <AdminLibrariesPage />
      ) : active === 'users' ? (
        <AdminUsersPage />
      ) : (
        <AdminBackupsPage />
      )}
    </div>
  )
}
