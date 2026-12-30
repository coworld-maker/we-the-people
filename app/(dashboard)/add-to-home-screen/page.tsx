export const metadata = {
  title: 'Add to your home screen',
  description: 'Open Democracy Unlocked from your phone’s home screen like an app. Steps for iPhone and Android.',
}

const PHONES = [
  {
    name: 'iPhone (Safari)',
    steps: [
      <>Open this site in <strong>Safari</strong>.</>,
      <>Tap <strong>Share</strong> (the square with an arrow pointing up). If you don&rsquo;t see it, tap the page menu button next to the address first.</>,
      <>Scroll down and tap <strong>Add to Home Screen</strong>. If it isn&rsquo;t listed, tap <strong>Edit Actions</strong> at the bottom and add it.</>,
      <>Turn on <strong>Open as Web App</strong>, then tap <strong>Add</strong>.</>,
    ],
    source: { href: 'https://support.apple.com/guide/iphone/iphea86e5236/ios', label: 'Apple’s instructions' },
  },
  {
    name: 'Android (Chrome)',
    steps: [
      <>Open this site in <strong>Chrome</strong>.</>,
      <>Tap <strong>More</strong> (the three dots to the right of the address).</>,
      <>Tap <strong>Install and create shortcut</strong>, then <strong>Install</strong>.</>,
      <>Follow the steps on your screen.</>,
    ],
    source: { href: 'https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid', label: 'Google’s instructions' },
  },
]

export default function AddToHomeScreenPage() {
  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="font-serif font-normal text-4xl sm:text-5xl leading-[1.1] tracking-tight text-[--accent] text-balance">
        Add Democracy Unlocked to your home screen
      </h1>
      <p className="mt-5 text-lg text-[--text-secondary] leading-relaxed">
        It opens like an app, with nothing to download from a store and no account needed. You need to be online, so the
        votes you see are current.
      </p>

      {PHONES.map(phone => (
        <section key={phone.name} className="mt-12">
          <h2 className="font-serif font-normal text-3xl leading-[1.15] tracking-tight text-[--accent]">{phone.name}</h2>
          <ol className="mt-5 list-decimal pl-6 space-y-3 text-lg text-[--text-secondary] leading-relaxed marker:text-[--accent] marker:font-semibold">
            {phone.steps.map((step, i) => <li key={i} className="pl-2">{step}</li>)}
          </ol>
          <p className="mt-4 text-sm text-[--text-muted]">
            Menus change between versions. If yours looks different, see{' '}
            <a href={phone.source.href} target="_blank" rel="noopener noreferrer" className="text-[--accent] underline">
              {phone.source.label}<span className="sr-only"> (opens in a new tab)</span>
            </a>.
          </p>
        </section>
      ))}
    </div>
  )
}
