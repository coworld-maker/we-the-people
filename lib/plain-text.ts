/**
 * For AI text shown as plain text (whitespace-pre-line, no Markdown renderer):
 * Markdown the model writes anyway would appear as literal "#" and "**". Drop
 * the markers, keep the words; list dashes become bullets.
 */
export function stripMarkdown(s: string): string {
  return s
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
