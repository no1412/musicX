import { useEffect, useState } from 'react'
import { UserRound } from 'lucide-react'

type AvatarUser = {
  username?: string
  display_name?: string
  avatar?: string
}

/**
 * Renders the uploaded avatar when present, otherwise the built-in system default
 * avatar (warm gradient circle with a person glyph). The image falls back to the
 * default if a stored data URL fails to decode.
 */
export function UserAvatar({ user, className = 'h-9 w-9' }: { user: AvatarUser; className?: string }) {
  const [failed, setFailed] = useState(false)
  const avatar = user.avatar ?? ''
  useEffect(() => {
    setFailed(false)
  }, [avatar])
  if (avatar && !failed) {
    return (
      <img
        src={avatar}
        alt={`${user.display_name || user.username || '用户'}的头像`}
        draggable={false}
        onError={() => setFailed(true)}
        className={`${className} flex-none rounded-full bg-ink-800 object-cover`}
      />
    )
  }
  return (
    <span
      role="img"
      aria-label="系统默认头像"
      title="系统默认头像"
      className={`${className} flex flex-none items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-amber-300 via-orange-500 to-rose-500 text-on-accent shadow-sm`}
    >
      <UserRound className="h-[58%] w-[58%]" strokeWidth={2.4} aria-hidden />
    </span>
  )
}
