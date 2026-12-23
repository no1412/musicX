import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Compass } from 'lucide-react'
import { useAuthStatus, useMe } from './hooks/useAuth'
import { Layout } from './components/Layout'
import { FullScreenLoader } from './components/ui'
import { LoginPage, SetupPage } from './pages/LoginPage'
import { HomePage } from './pages/HomePage'
import { SongsPage } from './pages/SongsPage'
import { TrackDetailPage } from './pages/TrackDetailPage'
import { AlbumsPage } from './pages/AlbumsPage'
import { AlbumDetailPage } from './pages/AlbumDetailPage'
import { ArtistsPage } from './pages/ArtistsPage'
import { ArtistDetailPage } from './pages/ArtistDetailPage'
import { PlaylistsPage } from './pages/PlaylistsPage'
import { PlaylistDetailPage } from './pages/PlaylistDetailPage'
import { FavoritesPage } from './pages/FavoritesPage'
import { HistoryPage } from './pages/HistoryPage'
import { SearchPage } from './pages/SearchPage'
import { SettingsPage } from './pages/SettingsPage'
import { AdminLibrariesPage } from './pages/admin/AdminLibrariesPage'
import { AdminUsersPage } from './pages/admin/AdminUsersPage'
import { AdminBackupsPage } from './pages/admin/AdminBackupsPage'

function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe()
  const status = useAuthStatus()
  const location = useLocation()

  if (me.isLoading || status.isLoading) return <FullScreenLoader />
  if (status.data?.setup_required) return <Navigate to="/setup" replace />
  if (!me.data) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const me = useMe()
  if (me.data?.user.role !== 'admin') return <Navigate to="/" replace />
  return <>{children}</>
}

function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <Compass size={44} className="text-amber-400/80" />
      <h1 className="text-2xl font-bold text-cream">页面不存在</h1>
      <p className="text-sm text-mute">你访问的地址可能已变更或从未存在。</p>
      <Link to="/" className="btn-primary">
        返回首页
      </Link>
    </div>
  )
}

export default function App() {
  const qc = useQueryClient()

  // The API client broadcasts 401s from any request; drop the cached session so
  // guarded routes bounce back to the login screen.
  useEffect(() => {
    const onUnauthorized = () => {
      qc.setQueryData(['me'], null)
      void qc.invalidateQueries({ queryKey: ['me'] })
    }
    window.addEventListener('musicx:unauthorized', onUnauthorized)
    return () => window.removeEventListener('musicx:unauthorized', onUnauthorized)
  }, [qc])

  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={<LoginPage />} />

      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<HomePage />} />
        <Route path="songs" element={<SongsPage />} />
        <Route path="songs/:id" element={<TrackDetailPage />} />
        <Route path="albums" element={<AlbumsPage />} />
        <Route path="albums/:id" element={<AlbumDetailPage />} />
        <Route path="artists" element={<ArtistsPage />} />
        <Route path="artists/:id" element={<ArtistDetailPage />} />
        <Route path="playlists" element={<PlaylistsPage />} />
        <Route path="playlists/:id" element={<PlaylistDetailPage />} />
        <Route path="favorites" element={<FavoritesPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="admin/libraries"
          element={
            <RequireAdmin>
              <AdminLibrariesPage />
            </RequireAdmin>
          }
        />
        <Route
          path="admin/users"
          element={
            <RequireAdmin>
              <AdminUsersPage />
            </RequireAdmin>
          }
        />
        <Route
          path="admin/backups"
          element={
            <RequireAdmin>
              <AdminBackupsPage />
            </RequireAdmin>
          }
        />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
