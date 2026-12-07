/**
 * The one-line "TL;DR:" that opens every current-format AI analysis
 * (Bill.aiSummary), e.g. "Stops making pennies and rounds cash payments to
 * nearest five cents." Lists use it as the headline, with the official title
 * underneath, because official titles are often legal boilerplate ("Providing
 * for congressional disapproval under chapter 8 of title 5…").
 *
 * Null for legacy-format analyses and anything implausibly short or long, so
 * callers fall back to the official title. Always mark the result as AI-written
 * where it's shown.
 */
export function billTldr(aiSummary: string | null | undefined): string | null {
  const m = /^TL;DR:\s*(.+?)\s*(?:\n|$)/.exec(aiSummary ?? '')
  const s = m?.[1]?.trim()
  return s && s.length >= 15 && s.length <= 240 ? s : null
}
