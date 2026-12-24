const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: token('ink-950'),
          900: token('ink-900'),
          850: token('ink-850'),
          800: token('ink-800'),
          750: token('ink-750'),
          700: token('ink-700'),
          600: token('ink-600'),
          500: token('ink-500'),
        },
        cream: token('cream'),
        sand: token('sand'),
        mute: token('mute'),
        'on-accent': token('on-accent'),
        'row-hover': token('row-hover'),
        amber: {
          50: token('amber-50'),
          100: token('amber-100'),
          200: token('amber-200'),
          300: token('amber-300'),
          400: token('amber-400'),
          500: token('amber-500'),
          600: token('amber-600'),
          700: token('amber-700'),
          800: token('amber-800'),
          900: token('amber-900'),
        },
        orange: {
          400: token('orange-400'),
          500: token('orange-500'),
          800: token('orange-800'),
        },
        rose: {
          100: token('rose-100'),
          200: token('rose-200'),
          300: token('rose-300'),
          400: token('rose-400'),
          500: token('rose-500'),
          600: token('rose-600'),
          950: token('rose-950'),
        },
        emerald: {
          100: token('emerald-100'),
          200: token('emerald-200'),
          300: token('emerald-300'),
          400: token('emerald-400'),
          500: token('emerald-500'),
          950: token('emerald-950'),
        },
        sky: {
          300: token('sky-300'),
          500: token('sky-500'),
        },
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
      },
      boxShadow: {
        glow: 'var(--shadow-glow)',
        bar: 'var(--shadow-bar)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(14px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        equalize: {
          '0%, 100%': { transform: 'scaleY(0.35)' },
          '50%': { transform: 'scaleY(1)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.25s ease-out both',
        'slide-up': 'slide-up 0.3s cubic-bezier(0.2, 0.8, 0.2, 1) both',
      },
    },
  },
  plugins: [],
}
