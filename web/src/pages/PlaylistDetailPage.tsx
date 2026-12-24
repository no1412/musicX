import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, Check, ChevronLeft, ListMusic, Pencil, Play, RotateCcw, Shuffle, Trash2 } from 'lucide-react'
import { del, errorMessage, get, patch, put } from '../lib/api'
import { fileToPlaylistCoverDataUrl } from '../lib/avatar'
import { formatDuration } from '../lib/format'
import { invalidatePlaylists } from '../lib/invalidate'
import type { Playlist, PlaylistCoverSource, PlaylistSummary } from '../lib/types'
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

  const [coverOpen, setCoverOpen] = useState(false)
  const [coverMode, setCoverMode] = useState<PlaylistCoverSource>('auto')
  const [coverTrackId, setCoverTrackId] = useState('')
  const [coverImage, setCoverImage] = useState('')
  const [coverError, setCoverError] = useState('')
  const [coverUploading, setCoverUploading] = useState(false)
  const coverInputRef = useRef<HTMLInputElement>(null)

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

  const updateCover = useMutation({
    mutationFn: (payload: { track_id?: string; image?: string }) =>
      put<PlaylistSummary>(`/playlists/${encodeURIComponent(id)}/cover`, payload),
    onSuccess: (updated) => {
      toast('歌单封面已更新', 'success')
      setCoverOpen(false)
      qc.setQueryData<Playlist>(['playlist', id], (prev) => (prev ? { ...prev, ...updated } : prev))
      void invalidatePlaylists(qc, id)
    },
    onError: (err) => setCoverError(errorMessage(err)),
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

  const coverTracks = tracks.filter((t) => t.has_cover)
  const coverPreviewTrack =
    coverMode === 'track'
      ? tracks.find((t) => t.id === coverTrackId)
      : coverMode === 'auto'
        ? coverTracks[0]
        : undefined
  const coverPending = updateCover.isPending || coverUploading

  const openCover = () => {
    const source = playlist.cover_source ?? 'auto'
    setCoverMode(source)
    setCoverTrackId(source === 'track' ? playlist.cover_track_id ?? '' : '')
    setCoverImage('')
    setCoverError('')
    setCoverOpen(true)
  }

  const uploadCover = async (file: File) => {
    setCoverUploading(true)
    setCoverError('')
    try {
      const dataUrl = await fileToPlaylistCoverDataUrl(file)
      setCoverImage(dataUrl)
      setCoverMode('image')
      setCoverTrackId('')
    } catch (err) {
      setCoverError(errorMessage(err))
    } finally {
      setCoverUploading(false)
    }
  }

  const submitCover = () => {
    setCoverError('')
    if (coverMode === 'track') {
      if (!coverTrackId) {
        setCoverError('请选择一首歌曲作为封面')
        return
      }
      updateCover.mutate({ track_id: coverTrackId })
      return
    }
    if (coverMode === 'image') {
      if (!coverImage) {
        setCoverOpen(false)
        return
      }
      updateCover.mutate({ image: coverImage })
      return
    }
    if ((playlist.cover_source ?? 'auto') === 'auto') {
      setCoverOpen(false)
      return
    }
    updateCover.mutate({})
  }

  return (
    <div>
      {backLink}
      <section className="relative mb-8 overflow-hidden rounded-3xl border border-ink-700/70 bg-gradient-to-br from-ink-800 via-ink-850 to-ink-900 p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-orange-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
          <div className="relative h-40 w-40 flex-none sm:h-52 sm:w-52">
            <Cover
              kind="playlist"
              id={playlist.id}
              label={playlist.name}
              size={500}
              version={playlist.updated_at}
              className="h-full w-full shadow-2xl"
              rounded="rounded-2xl"
            />
            <button
              type="button"
              onClick={openCover}
              className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur transition hover:bg-black/80"
              aria-label="更换歌单封面"
              title="更换歌单封面"
            >
              <Camera size={13} />
              更换封面
            </button>
          </div>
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

      <Modal
        open={coverOpen}
        onClose={() => setCoverOpen(false)}
        title="更换歌单封面"
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-ghost mr-auto !px-2.5"
              disabled={coverPending}
              onClick={() => {
                setCoverMode('auto')
                setCoverTrackId('')
                setCoverImage('')
                setCoverError('')
              }}
            >
              <RotateCcw size={14} />
              恢复自动封面
            </button>
            <button type="button" className="btn-secondary" onClick={() => setCoverOpen(false)} disabled={coverPending}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={submitCover} disabled={coverPending}>
              {updateCover.isPending ? <Spinner className="h-4 w-4" /> : <Check size={15} />}
              保存封面
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="flex items-center gap-4 rounded-2xl border border-ink-700/70 bg-ink-900/50 p-4">
            <div className="h-20 w-20 flex-none overflow-hidden rounded-xl">
              {coverMode === 'image' && coverImage ? (
                <img src={coverImage} alt="封面预览" className="h-full w-full object-cover" />
              ) : coverPreviewTrack ? (
                <Cover kind="track" id={coverPreviewTrack.id} label={coverPreviewTrack.album_title} size={200} className="h-full w-full" rounded="rounded-xl" />
              ) : coverMode === 'auto' ? (
                <Cover kind="playlist" id="" label={playlist.name} size={200} className="h-full w-full" rounded="rounded-xl" />
              ) : (
                <Cover kind="playlist" id={playlist.id} label={playlist.name} size={200} version={playlist.updated_at} className="h-full w-full" rounded="rounded-xl" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-cream">封面预览</div>
              <p className="mt-1 text-xs leading-relaxed text-mute">
                从歌单里选择一首歌曲的海报作为封面，或上传自己的图片。也可以随时恢复为自动使用歌单内带封面的歌曲。
              </p>
              {coverError ? (
                <div className="mt-2 text-xs text-rose-300" role="alert">
                  {coverError}
                </div>
              ) : null}
            </div>
          </div>

          <div>
            <div className="label">从歌单歌曲中选择</div>
            {coverTracks.length === 0 ? (
              <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-3 text-xs text-mute">
                歌单里还没有带封面海报的歌曲，可以上传自定义图片作为封面。
              </div>
            ) : (
              <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4 md:grid-cols-5">
                {coverTracks.map((t) => {
                  const active = coverMode === 'track' && coverTrackId === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setCoverMode('track')
                        setCoverTrackId(t.id)
                        setCoverImage('')
                        setCoverError('')
                      }}
                      className={`group flex min-w-0 flex-col gap-1.5 rounded-xl border p-1.5 text-left transition ${
                        active ? 'border-amber-500/70 bg-amber-500/10' : 'border-ink-700/70 bg-ink-900/50 hover:border-ink-500'
                      }`}
                      aria-pressed={active}
                    >
                      <span className="relative block overflow-hidden rounded-lg">
                        <Cover kind="track" id={t.id} label={t.album_title} size={200} className="aspect-square w-full" rounded="rounded-lg" />
                        {active ? (
                          <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-on-accent">
                            <Check size={12} />
                          </span>
                        ) : null}
                      </span>
                      <span className={`truncate text-[11px] ${active ? 'text-amber-200' : 'text-sand'}`}>{t.title}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div>
            <div className="label">或上传自定义封面</div>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.currentTarget.value = ''
                if (file) void uploadCover(file)
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-secondary"
                disabled={coverPending}
                onClick={() => coverInputRef.current?.click()}
              >
                {coverUploading ? <Spinner className="h-4 w-4" /> : <Camera size={15} />}
                {coverUploading ? '处理中…' : '上传图片'}
              </button>
              <span className="text-xs text-mute">
                {coverMode === 'image' && coverImage
                  ? '已选择自定义图片，保存后生效'
                  : '支持 PNG、JPG、WebP，会自动裁剪为正方形并压缩'}
              </span>
            </div>
          </div>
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
