// A short CSS entrance fade. This used to be a framer-motion `whileInView`
// wrapper: the server sent every section at opacity 0, and nothing appeared
// until JavaScript loaded and the observer fired — the dashboard and Act pages
// sat blank for a moment on every visit. A CSS animation starts at first paint,
// needs no JS, and is cut to ~0 by the global prefers-reduced-motion rule.

interface Props {
  children: React.ReactNode
  className?: string
  delay?: number          // seconds (e.g. 0.1); capped so nothing waits long
}

const MAX_DELAY = 0.12

export default function FadeIn({ children, className, delay = 0 }: Props) {
  return (
    <div
      className={['animate-fade-in', className].filter(Boolean).join(' ')}
      style={delay ? { animationDelay: `${Math.min(delay, MAX_DELAY)}s` } : undefined}
    >
      {children}
    </div>
  )
}
