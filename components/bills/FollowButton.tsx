'use client'

import { useState, useEffect } from 'react'
import { Bell, BellOff, Loader2 } from 'lucide-react'

interface Props {
  billId: string
  className?: string
}

export default function FollowButton({ billId, className }: Props) {
  const [following, setFollowing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState(false)
  const [flash, setFlash] = useState<'followed' | 'unfollowed' | 'error' | null>(null)

  useEffect(() => {
    fetch(`/api/bills/follow?billId=${billId}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setFollowing(d.following) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [billId])

  async function toggle() {
    if (toggling) return
    setToggling(true)
    try {
      const res = await fetch('/api/bills/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ billId }),
      })
      if (res.ok) {
        const d = await res.json()
        setFollowing(d.following)
        setFlash(d.following ? 'followed' : 'unfollowed')
      } else {
        setFlash('error')
      }
    } catch {
      setFlash('error')
    }
    setTimeout(() => setFlash(null), 2500)
    setToggling(false)
  }

  if (loading) {
    return (
      <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[--border] text-xs text-[--text-muted] ${className ?? ''}`}>
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>Follow</span>
      </div>
    )
  }

  return (
    <div className="relative">
      <button
        onClick={toggle}
        disabled={toggling}
        title={following ? 'Stop following this bill' : 'Get an alert when this bill passes, fails or becomes law'}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
          following
            ? 'bg-accent/10 border-accent/30 text-[--accent] hover:bg-red-50 hover:border-red-300 hover:text-red-600'
            : 'border-[--border] text-[--text-secondary] hover:border-accent/40 hover:text-[--accent]'
        } ${className ?? ''}`}
      >
        {following
          ? <BellOff className="w-3.5 h-3.5" />
          : <Bell className="w-3.5 h-3.5" />
        }
        {following ? 'Following' : 'Follow'}
      </button>

      {flash && (
        // Fixed on phones: this button's row wraps, so it can sit at either edge and cut the message off.
        <div role="status" className="fixed bottom-24 sm:absolute sm:bottom-auto sm:top-full left-1/2 -translate-x-1/2 sm:mt-2 px-3 py-1.5 rounded-lg text-2xs font-semibold whitespace-nowrap shadow-md z-10 pointer-events-none
          bg-[--surface] border border-[--border] text-[--text]">
          {flash === 'followed' ? 'We’ll alert you if it passes or fails'
            : flash === 'unfollowed' ? 'Unfollowed'
            : 'Couldn\'t update — try again'}
        </div>
      )}
    </div>
  )
}
