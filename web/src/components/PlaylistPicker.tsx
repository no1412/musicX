import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListMusic, Plus } from 'lucide-react'
import { errorMessage, get, post, qs } from '../lib/api'
import { invalidatePlaylists } from '../lib/invalidate'
import type { Paged, PlaylistSummary } from '../lib/types'
import { useUI } from '../stores/ui'
import { ArtistLinks } from './ArtistLinks'
import { Modal, Spinner } from './ui'

/** Modal opened from track menus to add the selected track to a playlist. */
export function PlaylistPicker() {
  const track = useUI((s) => s.pickerTrack)
  const openPicker = useUI((s) => s.openPicker)
  const toast = useUI((s) => s.toast)
  const qc = useQueryClient()
  const [newName, setNewName] = useState('')
  const [added, setAdded] = useState<Record<string, string>>({})
  const trackId = track?.id ?? ''

  const playlists = useQuery({
    queryKey: ['playlists', 'picker', trackId],
    queryFn: () => get<Paged<PlaylistSummary>>(`/playlists${qs({ page_size: 200, track_id: trackId })}`),
    enabled: Boolean(track),
  })

  useEffect(() => {
    setAdded({})
    setNewName('')
  }, [trackId])

  const add = useMutation({
    mutationFn: ({ playlistId, playlistName, trackId }: { playlistId: string; playlistName: string; trackId: string }) =>
      post<void>(`/playlists/${encodeURIComponent(playlistId)}/tracks`, { track_id: trackId }).then(() => ({ playlistId, playlistName })),
    onSuccess: ({ playlistId, playlistName }) => {
      setAdded((prev) => ({ ...prev, [playlistId]: playlistName }))
      toast(`已添加到「${playlistName}」`, 'success')
      void invalidatePlaylists(qc, playlistId)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const createAndAdd = useMutation({
    mutationFn: async ({ name, trackId }: { name: string; trackId: string }) => {
      const created = await post<PlaylistSummary>('/playlists', { name, description: '' })
      await post<void>(`/playlists/${encodeURIComponent(created.id)}/tracks`, { track_id: trackId })
      return created
    },
    onSuccess: (created) => {
      setNewName('')
      setAdded((prev) => ({ ...prev, [created.id]: created.name }))
      toast(`已创建「${created.name}」并添加歌曲`, 'success')
      void invalidatePlaylists(qc, created.id)
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  })

  const close = () => {
    openPicker(null)
    setAdded({})
    setNewName('')
  }

  if (!track) return null
  const items = playlists.data?.items ?? []

  return (
    <Modal open={Boolean(track)} onClose={close} title="添加到歌单" size="md">
      <div className="mb-4 flex items-center gap-3 rounded-xl border border-ink-700/70 bg-ink-900/60 px-3.5 py-2.5">
        <ListMusic size={18} className="flex-none text-amber-400" />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-cream">{track.title}</div>
          <div className="truncate text-xs text-mute">
            <ArtistLinks track={track} onNavigate={close} />
          </div>
        </div>
      </div>

      {playlists.isLoading ? (
        <div className="flex justify-center py-8">
          <Spinner className="h-6 w-6 text-amber-400" />
        </div>
      ) : items.length === 0 ? (
        <p className="mb-3 py-3 text-center text-sm text-mute">你还没有歌单，在下面新建一个吧</p>
      ) : (
        <div className="mb-4 max-h-64 space-y-1 overflow-y-auto pr-1">
          {items.map((p) => {
            const done = Boolean(added[p.id]) || Boolean(p.has_track)
            const pending = add.isPending && add.variables?.playlistId === p.id
            return (
              <button
                key={p.id}
                type="button"
                disabled={done || add.isPending}
                title={done ? '该歌曲已在此歌单中' : undefined}
                onClick={() => add.mutate({ playlistId: p.id, playlistName: p.name, trackId: track.id })}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-row-hover disabled:cursor-default disabled:hover:bg-transparent"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-cream">{p.name}</div>
                  <div className="truncate text-xs text-mute">
                    {p.track_count} 首{p.description ? ` · ${p.description}` : ''}
                  </div>
                </div>
                <span className={`chip flex-none ${done ? 'bg-emerald-500/15 text-emerald-300' : 'bg-ink-700 text-sand'}`}>
                  {pending ? <Spinner className="h-3.5 w-3.5" /> : done ? '已添加' : '添加'}
                </span>
              </button>
            )
          })}
        </div>
      )}

      <div className="border-t border-ink-700/60 pt-4">
        <div className="label">新建歌单并添加</div>
        <div className="flex gap-2">
          <input
            className="input"
            placeholder="输入歌单名称"
            value={newName}
            maxLength={80}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim() && !createAndAdd.isPending) {
                createAndAdd.mutate({ name: newName.trim(), trackId: track.id })
              }
            }}
          />
          <button
            type="button"
            className="btn-primary flex-none"
            disabled={!newName.trim() || createAndAdd.isPending}
            onClick={() => createAndAdd.mutate({ name: newName.trim(), trackId: track.id })}
          >
            {createAndAdd.isPending ? <Spinner className="h-4 w-4" /> : <Plus size={16} />}
            新建
          </button>
        </div>
      </div>
    </Modal>
  )
}
