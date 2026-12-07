import { describe, it, expect } from 'vitest'
import { toPublicAuthor, publicThread } from '../lib/data/discussionAuthor'

// What the DB rows look like: extra identity fields the shape must drop.
const row = (extra: Record<string, unknown>) => ({ id: 'u1', firstName: 'Ada', lastName: 'Lovelace', username: null, ...extra })

describe('toPublicAuthor', () => {
  it('uses the username when there is one', () => {
    expect(toPublicAuthor(row({ username: 'ada' })).displayName).toBe('@ada')
  })

  it('never falls back to a real name', () => {
    expect(toPublicAuthor(row({})).displayName).toBe('Citizen')
  })

  it('sends no name or account id to the browser', () => {
    const out = toPublicAuthor(row({ username: 'ada' }))
    expect(Object.keys(out).sort()).toEqual(['displayName', 'username'])
    expect(JSON.stringify(out)).not.toMatch(/Lovelace|Ada"|u1/)
  })
})

describe('publicThread', () => {
  it('replaces authors in nested replies too', () => {
    const thread = {
      id: 'c1', content: 'hi',
      user: row({}),
      replies: [{
        id: 'c2', content: 'yo',
        user: row({ firstName: 'Grace', lastName: 'Hopper' }),
        replies: [{ id: 'c3', content: 'ok', user: row({ username: 'alan' }) }],
      }],
    }
    const out = publicThread(thread)
    const json = JSON.stringify(out)
    expect(json).not.toMatch(/Lovelace|Hopper|Grace|firstName|lastName|"u1"/)
    expect(out.user.displayName).toBe('Citizen')
    expect(out.replies?.[0].user.displayName).toBe('Citizen')
    expect(out.replies?.[0].replies?.[0].user.displayName).toBe('@alan')
    expect(out.content).toBe('hi')
  })
})
