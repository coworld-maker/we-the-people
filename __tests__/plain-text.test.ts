import { describe, it, expect } from 'vitest'
import { stripMarkdown } from '@/lib/plain-text'

describe('stripMarkdown', () => {
  it('drops headings, bold and italics, keeping the words', () => {
    expect(stripMarkdown('# Title\n\n## What It Does\n\nThe **Preamble** tells the world *why*.'))
      .toBe('Title\n\nWhat It Does\n\nThe Preamble tells the world why.')
  })

  it('turns list dashes into bullets', () => {
    expect(stripMarkdown('- one\n- two')).toBe('• one\n• two')
  })

  it('leaves plain text and math-like asterisks alone', () => {
    expect(stripMarkdown('A plain paragraph.')).toBe('A plain paragraph.')
    expect(stripMarkdown('2 * 3 = 6')).toBe('2 * 3 = 6')
  })
})
