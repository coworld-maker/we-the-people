'use client'

import { useState, useEffect, useRef } from 'react'
import { Bell, X } from 'lucide-react'
import Link from 'next/link'
import { billHref } from '@/lib/data/billSlug'

interface Notification {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  createdAt: string
  bill?: { id: string; congress: string; billType: string; billNumber: string; shortTitle: string | null; title: string } | null
}

function timeAgo(d: string) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unread, setUnread] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Load on mount
  useEffect(() => {
    fetch('/api/notifications')
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => {
        setNotifications(d.notifications)
        setUnread(d.unreadCount)
      })
      .catch(() => setFailed(true))
      .finally(() => setLoaded(true))
  }, [])

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Only what the list shows: any further unread ones stay counted and come next time.
  function markShownRead() {
    const ids = notifications.filter(n => !n.read).map(n => n.id)
    setUnread(u => Math.max(0, u - ids.length))
    setNotifications(n => n.map(x => ({ ...x, read: true })))
    fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).catch(() => {}) // they simply show as unread again on the next page
  }

  function handleOpen() {
    setOpen(o => !o)
    if (!open && notifications.some(n => !n.read)) markShownRead()
  }

  if (!loaded) return <div className="w-9 h-9" aria-hidden />

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={handleOpen}
        className="relative p-2 rounded-lg text-[--text-muted] hover:text-[--accent] hover:bg-[--surface-secondary] transition-colors"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="w-5 h-5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-2xs font-bold flex items-center justify-center leading-none">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-[--surface] rounded-2xl shadow-2xl border border-[--border] z-50 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-[--border] flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[--text]">Notifications</h3>
            <button onClick={() => setOpen(false)} aria-label="Close notifications" className="text-[--text-muted] hover:text-[--text] transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* List */}
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="w-8 h-8 text-[--text-muted] mx-auto mb-2 opacity-40" />
                <p className="text-sm text-[--text-muted]">{failed ? 'Couldn’t load your notifications' : 'No notifications yet'}</p>
                <p className="text-xs text-[--text-muted] mt-1">
                  {failed ? 'Refresh the page to try again.' : 'Follow a bill to hear when it passes, fails or becomes law. Add your ZIP to hear how your members of Congress vote.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[--border]">
                {notifications.map(n => (
                  <div key={n.id} className={`px-4 py-3 ${!n.read ? 'bg-accent/5' : ''}`}>
                    {n.bill ? (
                      <Link
                        href={billHref(n.bill)}
                        onClick={() => setOpen(false)}
                        className="block hover:bg-[--surface-secondary] -mx-4 px-4 py-1 transition-colors"
                      >
                        <p className="text-xs font-semibold text-[--text] leading-snug">{n.title}</p>
                        <p className="text-xs text-[--text-muted] mt-0.5 leading-snug">{n.message}</p>
                        <p className="text-2xs text-[--text-muted] mt-1">{timeAgo(n.createdAt)}</p>
                      </Link>
                    ) : (
                      <>
                        <p className="text-xs font-semibold text-[--text] leading-snug">{n.title}</p>
                        <p className="text-xs text-[--text-muted] mt-0.5 leading-snug">{n.message}</p>
                        <p className="text-2xs text-[--text-muted] mt-1">{timeAgo(n.createdAt)}</p>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[--border] flex items-center justify-between">
            <Link
              href="/account/privacy#alerts"
              onClick={() => setOpen(false)}
              className="text-2xs font-semibold text-[--accent] hover:underline"
            >
              Alerts and your ZIP
            </Link>
            <Link
              href="/bills"
              onClick={() => setOpen(false)}
              className="text-2xs font-semibold text-[--accent] hover:underline"
            >
              Browse bills →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
