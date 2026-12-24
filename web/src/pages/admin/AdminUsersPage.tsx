import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Camera, Check, Library as LibraryIcon, Pencil, RotateCcw, Shield, ShieldOff, Trash2, UserPlus, Users as UsersIcon } from 'lucide-react'
import { del, errorMessage, get, patch, post } from '../../lib/api'
import { fileToAvatarDataUrl } from '../../lib/avatar'
import type { Library, User } from '../../lib/types'
import { useMe } from '../../hooks/useAuth'
import { useUI } from '../../stores/ui'
import { ConfirmDialog, EmptyState, ErrorState, Field, Modal, PageLoader, Spinner } from '../../components/ui'
import { UserAvatar } from '../../components/UserAvatar'

type ModalState = { mode: 'create' } | { mode: 'edit'; user: User } | null

function RoleChip({ role }: { role: string }) {
  return role === 'admin' ? (
    <span className="chip bg-amber-500/15 text-amber-300">
      <Shield size={11} />
      管理员
    </span>
  ) : (
    <span className="chip bg-ink-700 text-sand">普通用户</span>
  )
}

export function AdminUsersPage() {
  const qc = useQueryClient()
  const toast = useUI((s) => s.toast)
  const me = useMe()
  const myId = me.data?.user.id

  const [modal, setModal] = useState<ModalState>(null)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'admin' | 'user'>('user')
  const [disabled, setDisabled] = useState(false)
  const [selectedLibs, setSelectedLibs] = useState<string[]>([])
  const [avatar, setAvatar] = useState('')
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const users = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => get<{ items: User[] }>('/admin/users'),
  })

  const libraries = useQuery({
    queryKey: ['admin', 'libraries'],
    queryFn: () => get<{ items: Library[] }>('/admin/libraries'),
  })

  const libraryById = new Map((libraries.data?.items ?? []).map((l) => [l.id, l]))

  const create = useMutation({
    mutationFn: () =>
      post<User>('/admin/users', {
        username: username.trim(),
        display_name: displayName.trim(),
        password,
        role,
        avatar,
        library_ids: role === 'admin' ? [] : selectedLibs,
      }),
    onSuccess: (u) => {
      toast(`已创建用户「${u.display_name || u.username}」`, 'success')
      setModal(null)
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'libraries'] })
    },
    onError: (err) => setFormError(errorMessage(err)),
  })

  const update = useMutation({
    mutationFn: (target: User) => {
      const payload: Record<string, unknown> = {
        display_name: displayName.trim(),
        role,
        disabled,
        library_ids: selectedLibs,
        avatar,
      }
      if (password) payload.password = password
      return patch<User>(`/admin/users/${encodeURIComponent(target.id)}`, payload)
    },
    onSuccess: (u) => {
      toast(`已更新用户「${u.display_name || u.username}」`, 'success')
      setModal(null)
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'libraries'] })
      if (u.id === myId) void qc.invalidateQueries({ queryKey: ['me'] })
    },
    onError: (err) => setFormError(errorMessage(err)),
  })

  const remove = useMutation({
    mutationFn: (id: string) => del<void>(`/admin/users/${encodeURIComponent(id)}`),
    onSuccess: (_data, id) => {
      const target = deleteTarget
      if (target && target.id === id) setDeleteTarget(null)
      toast(`已删除用户「${target?.display_name || target?.username || ''}」`, 'success')
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'libraries'] })
    },
    onError: (err) => {
      toast(errorMessage(err), 'error')
      setDeleteTarget(null)
    },
  })

  const openCreate = () => {
    setUsername('')
    setDisplayName('')
    setPassword('')
    setRole('user')
    setDisabled(false)
    setSelectedLibs([])
    setAvatar('')
    setFormError('')
    setModal({ mode: 'create' })
  }

  const openEdit = (u: User) => {
    setUsername(u.username)
    setDisplayName(u.display_name)
    setPassword('')
    setRole(u.role)
    setDisabled(u.disabled)
    setSelectedLibs(u.library_ids ?? [])
    setAvatar(u.avatar ?? '')
    setFormError('')
    setModal({ mode: 'edit', user: u })
  }

  const uploadAvatar = async (file: File) => {
    setAvatarUploading(true)
    try {
      setAvatar(await fileToAvatarDataUrl(file))
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setAvatarUploading(false)
    }
  }

  const toggleLib = (id: string) => {
    setSelectedLibs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const submit = () => {
    setFormError('')
    if (modal?.mode === 'create') {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,31}$/.test(username.trim())) {
        setFormError('用户名需为 3-32 位字母、数字、下划线、点或短横线，且以字母或数字开头')
        return
      }
      if (password.length < 8) {
        setFormError('密码至少需要 8 位')
        return
      }
      if (displayName.trim().length > 40) {
        setFormError('昵称不能超过 40 个字符')
        return
      }
      create.mutate()
      return
    }
    if (modal?.mode === 'edit') {
      if (!displayName.trim()) {
        setFormError('昵称不能为空')
        return
      }
      if (password && password.length < 8) {
        setFormError('新密码至少需要 8 位')
        return
      }
      update.mutate(modal.user)
    }
  }

  const pending = create.isPending || update.isPending || avatarUploading
  const list = users.data?.items ?? []
  const libs = libraries.data?.items ?? []
  const publicLibs = libs.filter((l) => l.grant_all_users)
  const selectableLibs = libs.filter((l) => !l.grant_all_users)
  const allSelectableChosen = selectableLibs.length > 0 && selectableLibs.every((l) => selectedLibs.includes(l.id))

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cream">用户管理</h2>
          <p className="mt-1 text-sm text-mute">为每位成员创建独立账号，并按媒体库分配访问权限。歌单、收藏、播放记录与播放进度按账号完全隔离</p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}>
          <UserPlus size={16} />
          新建用户
        </button>
      </div>

      {users.isLoading ? (
        <PageLoader label="正在加载用户…" />
      ) : users.isError ? (
        <ErrorState message={errorMessage(users.error)} onRetry={() => void users.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon={<UsersIcon size={32} />} title="还没有用户" />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.map((u) => {
            const isSelf = u.id === myId
            const explicit = u.library_ids ?? []
            const effectiveIds =
              u.role === 'admin' ? [] : Array.from(new Set([...explicit, ...publicLibs.map((l) => l.id)]))
            return (
              <div key={u.id} className={`card flex items-start gap-3.5 p-4 ${u.disabled ? 'opacity-70' : ''}`}>
                <UserAvatar user={u} className="h-11 w-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-cream">{u.display_name || u.username}</span>
                    <span className="truncate text-xs text-mute">@{u.username}</span>
                    {isSelf ? <span className="chip bg-sky-500/15 text-sky-300">当前账号</span> : null}
                    <RoleChip role={u.role} />
                    {u.disabled ? (
                      <span className="chip bg-rose-500/15 text-rose-300">
                        <ShieldOff size={11} />
                        已停用
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-2 flex items-start gap-1.5 text-xs text-mute">
                    <LibraryIcon size={13} className="mt-0.5 flex-none text-mute/80" />
                    {u.role === 'admin' ? (
                      <span>可访问全部媒体库（管理员）</span>
                    ) : effectiveIds.length === 0 ? (
                      <span className="text-amber-300/80">尚未分配任何媒体库</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {effectiveIds.map((id) => {
                          const lib = libraryById.get(id)
                          const isPublic = Boolean(lib?.grant_all_users)
                          return (
                            <span
                              key={id}
                              className={`rounded-md px-1.5 py-0.5 ${
                                isPublic ? 'bg-emerald-500/10 text-emerald-200' : 'bg-ink-800 text-sand'
                              }`}
                            >
                              {lib?.name ?? '已删除的媒体库'}
                              {isPublic ? <span className="ml-1 text-[10px] opacity-80">普通用户可见</span> : null}
                            </span>
                          )
                        })}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-[11px] text-mute/70">创建于 {new Date(u.created_at).toLocaleDateString('zh-CN')}</div>
                </div>
                <div className="flex flex-none flex-col gap-1.5">
                  <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => openEdit(u)}>
                    <Pencil size={13} />
                    编辑
                  </button>
                  <button
                    type="button"
                    className="btn-secondary !px-3 !py-1.5 text-xs hover:!border-rose-500/50 hover:!text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={isSelf || remove.isPending}
                    title={isSelf ? '不能删除当前登录的账号' : '删除该用户及其所有关联信息'}
                    onClick={() => setDeleteTarget(u)}
                  >
                    <Trash2 size={13} />
                    删除
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.mode === 'edit' ? `编辑用户 · ${modal.user.username}` : '新建用户'}
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setModal(null)} disabled={pending}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={submit} disabled={pending}>
              {pending ? <Spinner className="h-4 w-4" /> : <Check size={15} />}
              {modal?.mode === 'edit' ? '保存修改' : '创建用户'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {modal?.mode === 'create' ? (
            <Field label="用户名" hint="3-32 位字母、数字、下划线、点或短横线，以字母或数字开头。创建后不可修改">
              <input className="input" value={username} autoComplete="off" placeholder="例如：alice" onChange={(e) => setUsername(e.target.value)} />
            </Field>
          ) : null}

          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-ink-700/70 bg-ink-900/50 p-4">
            <UserAvatar user={{ username, display_name: displayName || username, avatar }} className="h-16 w-16" />
            <div className="min-w-[200px] flex-1">
              <div className="text-sm font-medium text-cream">用户头像</div>
              <p className="mt-0.5 text-xs leading-relaxed text-mute">支持 PNG、JPG、WebP，会自动裁剪为正方形并压缩；未设置时显示系统默认头像。</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.currentTarget.value = ''
                    if (file) void uploadAvatar(file)
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary !px-3 !py-1.5 text-xs"
                  disabled={avatarUploading || pending}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  {avatarUploading ? <Spinner className="h-3.5 w-3.5" /> : <Camera size={14} />}
                  {avatarUploading ? '处理中…' : '上传头像'}
                </button>
                {avatar ? (
                  <button
                    type="button"
                    className="btn-ghost !px-3 !py-1.5 text-xs"
                    disabled={avatarUploading || pending}
                    onClick={() => setAvatar('')}
                  >
                    <RotateCcw size={14} />
                    恢复默认头像
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="昵称">
              <input className="input" value={displayName} maxLength={40} placeholder="显示名称" onChange={(e) => setDisplayName(e.target.value)} />
            </Field>
            <Field label={modal?.mode === 'edit' ? '重置密码（可选）' : '初始密码'} hint={modal?.mode === 'edit' ? '留空则保持原密码不变；至少 8 位' : '至少 8 位'}>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                value={password}
                placeholder={modal?.mode === 'edit' ? '不修改请留空' : '至少 8 位'}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </div>

          <div>
            <div className="label">角色</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('user')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  role === 'user' ? 'border-amber-500/60 bg-amber-500/10 text-amber-200' : 'border-ink-700 bg-ink-900/50 text-sand hover:border-ink-500'
                }`}
              >
                普通用户
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  role === 'admin' ? 'border-amber-500/60 bg-amber-500/10 text-amber-200' : 'border-ink-700 bg-ink-900/50 text-sand hover:border-ink-500'
                }`}
              >
                <Shield size={14} />
                管理员
              </button>
            </div>
          </div>

          {modal?.mode === 'edit' || modal?.mode === 'create' ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="label !mb-0">媒体库权限</span>
                {role === 'user' && selectableLibs.length > 0 ? (
                  <button
                    type="button"
                    className="text-xs text-amber-300 transition hover:text-amber-200"
                    onClick={() =>
                      setSelectedLibs(
                        allSelectableChosen
                          ? selectedLibs.filter((id) => !selectableLibs.some((l) => l.id === id))
                          : Array.from(new Set([...selectedLibs, ...selectableLibs.map((l) => l.id)])),
                      )
                    }
                  >
                    {allSelectableChosen ? '清空选择' : '全选'}
                  </button>
                ) : null}
              </div>
              {role === 'admin' ? (
                <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-3 text-xs leading-relaxed text-mute">
                  管理员账号自动拥有全部媒体库的访问权限，并且可以管理媒体库、扫描、用户与备份，无需单独授权。
                </div>
              ) : libs.length === 0 ? (
                <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-3 text-xs text-mute">
                  还没有媒体库。先在「设置 → 媒体库与扫描」中添加，再回来为用户分配权限。
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {libs.map((l) => {
                    const isPublic = Boolean(l.grant_all_users)
                    const checked = isPublic || selectedLibs.includes(l.id)
                    return (
                      <label
                        key={l.id}
                        className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                          isPublic
                            ? 'cursor-default border-emerald-500/30 bg-emerald-500/5'
                            : checked
                              ? 'cursor-pointer border-amber-500/50 bg-amber-500/10'
                              : 'cursor-pointer border-ink-700 bg-ink-900/50 hover:border-ink-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isPublic}
                          onChange={() => {
                            if (!isPublic) toggleLib(l.id)
                          }}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-cream">{l.name}</span>
                          <span className="block text-[11px] text-mute">
                            {isPublic ? '所有普通用户可见，无需单独授权' : `${l.track_count} 首歌曲`}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          ) : null}

          {modal?.mode === 'edit' ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-ink-700/70 bg-ink-900/50 px-3.5 py-3">
              <input type="checkbox" checked={disabled} onChange={(e) => setDisabled(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rose-500" />
              <span className="text-sm text-sand">
                <span className="block font-medium text-cream">停用该账号</span>
                <span className="mt-0.5 block text-xs text-mute">停用后将立即注销该账号的所有登录会话，且无法再登录。数据会保留，随时可以重新启用。</span>
              </span>
            </label>
          ) : null}

          {formError ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-200" role="alert">
              <AlertTriangle size={15} className="mt-0.5 flex-none" />
              <span>{formError}</span>
            </div>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除用户"
        message={
          deleteTarget ? (
            <>
              确定要删除用户「<span className="font-semibold text-cream">{deleteTarget.display_name || deleteTarget.username}</span>
              」（@{deleteTarget.username}）吗？该用户的所有歌单、收藏、最近播放记录、播放进度、听歌排行和登录会话都会被永久删除，且无法恢复。
            </>
          ) : (
            ''
          )
        }
        confirmText="永久删除"
        danger
        loading={remove.isPending}
        onConfirm={() => {
          if (deleteTarget) remove.mutate(deleteTarget.id)
        }}
        onClose={() => {
          if (!remove.isPending) setDeleteTarget(null)
        }}
      />
    </div>
  )
}
