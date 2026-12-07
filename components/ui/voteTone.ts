// One palette for vote positions and scores, site-wide.
//
// Why not green/red: on a nonpartisan record, green reads as "good" and red as
// "bad" (and red also reads as Republican), so a green Yea / red Nay quietly
// editorializes every vote. Yes is navy, No is gold, everything else is grey;
// the label always says which is which. Scores (alignment, attendance, party
// line) are plain navy at every value: no good/bad thresholds.
//
// Lives under components/ so Tailwind's content scan sees these class names.
// No opacity modifiers (`border-accent/25`): Tailwind 3 can't apply them
// to CSS-variable colours and silently emits nothing. Use the -light tokens.
// Party colours (R red, D blue) are identity, not judgement, and stay as is.

export type Tone = 'yes' | 'no' | 'other'

/** Map any stored position spelling to a tone. */
export function toneOf(position: string | null | undefined): Tone {
  const p = (position ?? '').toLowerCase()
  if (p === 'yes' || p === 'yea' || p === 'aye') return 'yes'
  if (p === 'no' || p === 'nay') return 'no'
  return 'other'
}

export const TONE = {
  yes: {
    text: 'text-[--accent]',
    soft: 'bg-[--accent-lighter]',
    pill: 'bg-[--accent-lighter] text-[--accent] border-[--accent-light]',
    bar: 'bg-[--accent]',
    border: 'border-[--accent]',
    hex: '#0A2463',
  },
  no: {
    text: 'text-[--gold-text]',
    soft: 'bg-[--gold-light]',
    pill: 'bg-[--gold-light] text-[--gold-text] border-[--gold-light]',
    // Bars, borders and chart fills use a darker gold than --gold: #C79A3E was
    // 2.6:1 on white, under the 3:1 WCAG asks of graphics; #A87F2E is 3.7:1
    // (3.0:1 on the bar track). Text uses --gold-text (≥4.9:1 everywhere).
    bar: 'bg-[#A87F2E]',
    border: 'border-[#A87F2E]',
    hex: '#A87F2E',
  },
  other: {
    text: 'text-[--text-muted]',
    soft: 'bg-[--surface-secondary]',
    pill: 'bg-[--surface-secondary] text-[--text-muted] border-[--border]',
    bar: 'bg-[--border-strong]',
    border: 'border-[--border-strong]',
    hex: '#94A3B8',
  },
} as const

/** Scores never change colour with their value. */
export const SCORE_TEXT = 'text-[--accent]'
export const SCORE_HEX = '#0A2463'
