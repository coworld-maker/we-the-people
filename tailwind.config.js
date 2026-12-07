// Opacity on a CSS-variable colour: Tailwind 3 silently drops classes like
// `border-[--accent]/40` (it can't split a var() into channels), which left 76
// borders, hovers and backgrounds unstyled — including the transparent mobile
// section bar. These named colours mix the variable with transparent, so
// `border-accent/40` and `bg-surface/95` work. Use them, not `[--var]/N`.
const mix = v => `color-mix(in srgb, var(${v}) calc(<alpha-value> * 100%), transparent)`

module.exports = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}'
  ],
  theme: {
    extend: {
      // Type floor (Dec 2026): nothing on the site renders below 12px. The
      // old one-off text-[8px]…text-[11px] sizes became `text-2xs` (12px), and
      // xs/sm moved up one step (12→13px, 14→15px). Over a third of the text on
      // bill pages measured under 12px, against about 2% on ProPublica.
      fontSize: {
        '2xs': ['0.75rem', { lineHeight: '1rem' }],
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
        sm: ['0.9375rem', { lineHeight: '1.4rem' }],
      },
      // Map the locked design tokens to real Tailwind utilities so components
      // stop reaching for raw palette values (the drift source). CSS variables
      // remain the source of truth in app/globals.css.
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'Cambria', 'Times New Roman', 'serif'],
      },
      colors: {
        accent: { DEFAULT: mix('--accent'), light: mix('--accent-light') },
        surface: { DEFAULT: mix('--surface'), secondary: mix('--surface-secondary') },
        muted: mix('--text-muted'),
        navy: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
        },
        gold: {
          DEFAULT: 'var(--gold)',
          hover: 'var(--gold-hover)',
          text: 'var(--gold-text)',
        },
        lean: {
          left: 'var(--lean-left)',
          center: 'var(--lean-center)',
          right: 'var(--lean-right)',
        },
      },
    }
  },
  plugins: [],
}
