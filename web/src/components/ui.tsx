import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X } from 'lucide-react'
import { useUI } from '../stores/ui'
import { coverUrl } from '../lib/format'

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden />
}

export function PageLoader({ label = '加载中…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-mute">
      <Spinner className="h-7 w-7 text-amber-400" />
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function FullScreenLoader({ label = '正在加载 MusicX…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-ink-950 text-mute">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-glow">
        <span className="text-2xl font-black text-on-accent">M</span>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Spinner className="h-4 w-4 text-amber-400" />
        {label}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-ink-700/80 px-6 py-14 text-center">
      {icon ? <div className="text-amber-400/80">{icon}</div> : null}
      <div className="text-base font-semibold text-cream">{title}</div>
      {description ? <p className="max-w-md text-sm leading-relaxed text-mute">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/5 px-6 py-12 text-center">
      <AlertCircle className="h-8 w-8 text-rose-400" />
      <div className="text-sm text-rose-200">{message}</div>
      {onRetry ? (
        <button className="btn-secondary" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  )
}

type ModalSize = 'sm' | 'md' | 'lg' | 'xl'

const modalSizes: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  size?: ModalSize
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 animate-fade-in bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative flex max-h-[90vh] w-full animate-slide-up flex-col overflow-hidden rounded-t-3xl border border-ink-700 bg-ink-850 shadow-2xl sm:rounded-2xl ${modalSizes[size]}`}
      >
        <div className="flex items-center justify-between border-b border-ink-700/70 px-5 py-4">
          <h3 className="text-base font-semibold text-cream">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-ink-700/70 px-5 py-4">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = '确认',
  danger = false,
  loading = false,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmText?: string
  danger?: boolean
  loading?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={loading}>
            取消
          </button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={loading}>
            {loading ? <Spinner className="h-4 w-4" /> : null}
            {confirmText}
          </button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-sand">{message}</div>
    </Modal>
  )
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts)
  const dismiss = useUI((s) => s.dismissToast)
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6">
      {toasts.map((t) => {
        const tone =
          t.kind === 'error'
            ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
            : t.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
              : 'border-ink-600 bg-ink-800/95 text-cream'
        const Icon = t.kind === 'error' ? AlertCircle : t.kind === 'success' ? CheckCircle2 : Info
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex max-w-md animate-slide-up items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur ${tone}`}
            role="status"
          >
            <Icon size={17} className="mt-0.5 flex-none opacity-90" />
            <span className="leading-relaxed">{t.message}</span>
            <button className="ml-1 flex-none opacity-60 transition hover:opacity-100" onClick={() => dismiss(t.id)} aria-label="关闭提示">
              <X size={15} />
            </button>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}

function pageWindow(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const out: (number | '…')[] = [1]
  const start = Math.max(2, page - 1)
  const end = Math.min(pages - 1, page + 1)
  if (start > 2) out.push('…')
  for (let i = start; i <= end; i++) out.push(i)
  if (end < pages - 1) out.push('…')
  out.push(pages)
  return out
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number
  pageSize: number
  total: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= 0) return null
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-mute">
      <div>
        共 {total} 条{total > pageSize ? ` · 第 ${page} / ${pages} 页` : ''}
      </div>
      {pages > 1 ? (
        <div className="flex items-center gap-1">
          <button className="icon-btn" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="上一页">
            <ChevronLeft size={18} />
          </button>
          {pageWindow(page, pages).map((p, i) =>
            p === '…' ? (
              <span key={`gap-${i}`} className="px-1.5 text-mute">
                …
              </span>
            ) : (
              <button
                key={p}
                onClick={() => onChange(p)}
                className={`h-9 min-w-9 rounded-full px-2.5 text-sm font-medium transition ${
                  p === page ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-on-accent' : 'text-sand hover:bg-ink-800 hover:text-cream'
                }`}
              >
                {p}
              </button>
            ),
          )}
          <button className="icon-btn" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="下一页">
            <ChevronRight size={18} />
          </button>
        </div>
      ) : null}
    </div>
  )
}

export type CoverKind = 'track' | 'album' | 'artist' | 'playlist'

/** Cover image with a graceful gradient + initials fallback. */
export function Cover({
  kind,
  id,
  label,
  size = 300,
  className = '',
  rounded = 'rounded-xl',
  version,
}: {
  kind: CoverKind
  id?: string
  label: string
  size?: number
  className?: string
  rounded?: string
  /** Optional cache-busting version (e.g. playlist updated_at) so cover edits refresh immediately. */
  version?: string | number
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [id, version])

  if (!id || failed) {
    const initials = (label || 'M').trim().slice(0, 2).toUpperCase()
    return (
      <div
        className={`${className} ${rounded} flex select-none items-center justify-center overflow-hidden bg-gradient-to-br from-amber-700 via-orange-800 to-rose-950 font-bold text-amber-50/90`}
        style={{ containerType: 'inline-size' }}
      >
        <span className="px-1 text-center leading-none" style={{ fontSize: 'clamp(12px, 32cqw, 64px)' }}>
          {initials}
        </span>
      </div>
    )
  }
  return (
    <img
      src={coverUrl(kind, id, size, version)}
      alt={label}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={`${className} ${rounded} bg-ink-800 object-cover`}
    />
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-mute">{hint}</span> : null}
    </label>
  )
}
