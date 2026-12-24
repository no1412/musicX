import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ListMusic, Pencil, Play, Shuffle, Trash2 } from 'lucide-react'
import { del, errorMessage, get, patch } from '../lib/api'
import { formatDuration } from '../lib/format'
import { invalidatePlaylists } from '../lib/invalidate'
import type { Playlist } from '../lib/types'
import { useBack, useScrollToTop } from '../hooks/useScroll'
import { usePlayer } from '../stores/player'
import { useUI } from '../stores/ui'
import { TrackTable } from '../components/TrackTable'
import { ConfirmDialog, Cover, EmptyState, ErrorState, Field, Modal, PageLoader, Spinner } from '../components/ui'

export function PlaylistDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)

  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [formError, setFormError] = useState('')

  const query = useQuery({
    queryKey: ['playlist', id],
    queryFn: () => get<Playlist>(`/playlists/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  })

  const update = useMutation({
    mutationFn: () => patch<Playlist>(`/playlists/${encodeURIComponent(id)}`, { name: name.trim(), description: description.trim() }),
    onSuccess: (updated) => {
      toast('歌单信息已更新', 'success')
      setEditOpen(false)
      qc.setQueryData(['playlist', id], updated)
      void invalidatePlaylists(qc, id)
    },
    onError: (err) => setFormError(errorMessage(err)),
  })

  const remove = useMutation({
    mutationFn: () => del<void>(`/playlists/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast('歌单已删除', 'success')
      void invalidatePlaylists(qc)
      navigate('/playlists', { replace: true })
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const back = useBack('/playlists')
  useScrollToTop()

  const backLink = (
    <button
      type="button"
      onClick={back}
      className="mb-4 inline-flex items-center gap-1 text-sm text-sand transition hover:text-amber-300"
    >
      <ChevronLeft size={16} />
      返回歌单
    </button>
  )

  if (query.isLoading) return <PageLoader />
  if (query.isError) {
    return (
      <div>
        {backLink}
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  const playlist = query.data
  if (!playlist) {
    return (
      <div>
        {backLink}
        <EmptyState icon={<ListMusic size={32} />} title="歌单不存在" description="这个歌单可能已被删除，或属于其他账号。" />
      </div>
    )
  }

  const tracks = playlist.tracks ?? []
  const totalMs = tracks.reduce((sum, t) => sum + (t.duration_ms || 0), 0)

  const playAll = (shuffle: boolean) => {
    if (!tracks.length) return
    usePlayer.getState().playQueue(tracks, 0, shuffle)
  }

  const openEdit = () => {
    setName(playlist.name)
    setDescription(playlist.description)
    setFormError('')
    setEditOpen(true)
  }

  const submitEdit = () => {
    if (!name.trim()) {
      setFormError('请输入歌单名称')
      return
    }
    setFormError('')
    update.mutate()
  }

  return (
    <div>
      {backLink}
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-orange-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
          <Cover kind="playlist" id={playlist.id} label={playlist.name} size={500} className="h-40 w-40 flex-none shadow-2xl sm:h-52 sm:w-52" rounded="rounded-2xl" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-widest text-amber-400/90">歌单</div>
            <h1 className="mt-1.5 text-balance break-words text-2xl font-extrabold leading-tight tracking-tight text-cream sm:text-4xl">{playlist.name}</h1>
            {playlist.description ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-sand/90">{playlist.description}</p> : null}
            <div className="mt-2 text-xs text-mute">
              {playlist.track_count} 首歌曲{totalMs > 0 ? ` · ${formatDuration(totalMs)}` : ''} · 更新于 {new Date(playlist.updated_at).toLocaleDateString('zh-CN')}
            </div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" className="btn-primary" disabled={!tracks.length} onClick={() => playAll(false)}>
                <Play size={16} fill="currentColor" />
                播放歌单
              </button>
              <button type="button" className="btn-secondary" disabled={!tracks.length} onClick={() => playAll(true)}>
                <Shuffle size={16} />
                随机播放
              </button>
              <button type="button" className="btn-ghost" onClick={openEdit}>
                <Pencil size={15} />
                编辑
              </button>
              <button type="button" className="btn-ghost hover:!text-rose-300" onClick={() => setDeleteOpen(true)}>
                <Trash2 size={15} />
                删除
              </button>
            </div>
          </div>
        </div>
      </section>

      {tracks.length === 0 ? (
        <EmptyState
          icon={<ListMusic size={32} />}
          title="歌单里还没有歌曲"
          description="前往全部歌曲，在任意歌曲的操作栏点击「添加到歌单」按钮，就能把它加入这个歌单。"
          action={
            <Link to="/songs" className="btn-primary">
              <Play size={15} fill="currentColor" />
              去挑选歌曲
            </Link>
          }
        />
      ) : (
        <TrackTable tracks={tracks} playlistId={playlist.id} showAlbum />
      )}

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="编辑歌单"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)} disabled={update.isPending}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={submitEdit} disabled={update.isPending}>
              {update.isPending ? <Spinner className="h-4 w-4" /> : null}
              保存
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="歌单名称">
            <input
              className="input"
              value={name}
              maxLength={80}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitEdit()
              }}
            />
          </Field>
          <Field label="简介（可选）">
            <textarea className="input min-h-[84px] resize-y" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          {formError ? <div className="text-sm text-rose-300">{formError}</div> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        title="删除歌单"
        message={
          <>
            确定要删除歌单「<span className="font-semibold text-cream">{playlist.name}</span>」吗？歌单中的歌曲文件不会被删除，但歌单本身及其排序无法恢复。
          </>
        }
        confirmText="删除歌单"
        danger
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  )
}
