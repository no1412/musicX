interface BrandMarkProps {
  size?: number
  className?: string
}

/**
 * MusicX 标识：薄荷绿圆角方块 + 白色音叉，与 favicon 及 Android 图标保持一致。
 * 这里内联绘制而非引用 /favicon.svg，便于后续按主题改色或做单色变体。
 */
export function BrandMark({ size = 40, className = '' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="MusicX"
    >
      <rect x="8" y="8" width="496" height="496" rx="116" fill="#10B981" />
      <g
        transform="translate(256 268) rotate(-9) scale(7.4) translate(-24 -24)"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="2.4">
          <path d="M7 8A19 19 0 0 0 7 38" />
          <path d="M41 8A19 19 0 0 1 41 38" />
        </g>
        <g stroke="#FFFFFF" strokeWidth="6.4">
          <path d="M16 4V26A8 8 0 0 0 32 26V4" />
          <path d="M24 34V44" />
        </g>
      </g>
    </svg>
  )
}
