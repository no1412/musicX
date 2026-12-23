import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListMusic, Plus } from 'lucide-react'
import { errorMessage, get, post } from '../lib/api'
import type { PlaylistSummary } from '../lib/types'
import { invalidatePlaylists } from '../lib/invalidate'
import { useUI } from '../stores/ui'
import { PlaylistGrid } from '../components/cards'
import { EmptyState, ErrorState, Field, Modal, PageLoader, Spinner } from '../components/ui'

export function PlaylistsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  const query = useQuery({
    queryKey: ['playlists'],
    queryFn: () => get<{ items: PlaylistSummary[] }>('/playlists'),
  })

  const create = useMutation({
    mutationFn: () => post<PlaylistSummary>('/playlists', { name: name.trim(), description: description.trim() }),
    onSuccess: (created) => {
      toast(`已创建歌单「${created.name}」`, 'success')
      setOpen(false)
      setName('')
      setDescription('')
      void invalidatePlaylists(qc, created.id)
      navigate(`/playlists/${created.id}`)
    },
    onError: (err) => setError(errorMessage(err)),
  })

  const items = query.data?.items ?? []

  const openModal = () => {
    setName('')
    setDescription('')
    setError('')
    setOpen(true)
  }

  const submit = () => {
    if (!name.trim()) {
      setError('请输入歌单名称')
      return
    }
    setError('')
    create.mutate()
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">歌单</h1>
          <p className="mt-1 text-sm text-mute">歌单仅自己可见，每个账号都有独立的歌单与收藏</p>
        </div>
        <button type="button" className="btn-primary" onClick={openModal}>
          <Plus size={16} />
          新建歌单
        </button>
      </div>

      {query.isLoading ? (
        <PageLoader label="正在加载歌单…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ListMusic size={32} />}
          title="还没有歌单"
          description="创建歌单来整理你喜欢的歌曲。歌单是私人的，只有你自己能看到和编辑。"
          action={
            <button type="button" className="btn-primary" onClick={openModal}>
              <Plus size={16} />
              新建歌单
            </button>
          }
        />
      ) : (
        <PlaylistGrid playlists={items} />
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="新建歌单"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={create.isPending}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={submit} disabled={create.isPending}>
              {create.isPending ? <Spinner className="h-4 w-4" /> : null}
              创建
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
              placeholder="例如：深夜循环"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit()
              }}
            />
          </Field>
          <Field label="简介（可选）">
            <textarea
              className="input min-h-[84px] resize-y"
              value={description}
              maxLength={500}
              placeholder="写一句描述…"
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          {error ? <div className="text-sm text-rose-300">{error}</div> : null}
        </div>
      </Modal>
    </div>
  )
}
