import { Database, Bot, Scale } from 'lucide-react'

export default function TrustBar() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 rounded-xl bg-[--surface] border border-[--border] text-2xs text-[--text-muted] mb-4">
      {/* Source */}
      <span className="flex items-start gap-1.5">
        <Database className="w-3 h-3 mt-0.5 shrink-0 text-[--accent]" />
        <span>
          Bill data from{' '}
          <a
            href="https://api.congress.gov"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[--accent] hover:underline"
          >
            Congress.gov API
          </a>
        </span>
      </span>

      {/* AI disclaimer */}
      <span className="flex items-start gap-1.5">
        <Bot className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
        <span>
          AI-generated summary{' '}
          <span className="text-amber-700 font-medium">· verify before acting</span>
        </span>
      </span>

      {/* Nonpartisan */}
      <span className="flex items-start gap-1.5">
        <Scale className="w-3 h-3 mt-0.5 shrink-0 text-[--text-muted]" />
        <span className="font-medium">Nonpartisan platform</span>
      </span>
    </div>
  )
}
