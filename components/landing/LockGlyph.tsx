import { DOME_SHACKLE_PATH, KEYHOLE_PATH } from '@/components/ui/Logo'

/** The logo's lock body (Logo.tsx), drawn on the same 48-unit grid. */
const BODY_PATH = 'M9.5 26h29a3 3 0 0 1 3 3v12.5a3 3 0 0 1-3 3h-29a3 3 0 0 1-3-3V29a3 3 0 0 1 3-3z'

/** The brand lock standing open, beside the home page's ZIP results. Decorative. */
export default function LockGlyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 -6 48 51" aria-hidden="true" focusable="false" className={className}>
      <path transform="translate(0 -6)" d={DOME_SHACKLE_PATH} fill="currentColor" />
      <path fillRule="evenodd" fill="currentColor" d={BODY_PATH + KEYHOLE_PATH} />
    </svg>
  )
}
