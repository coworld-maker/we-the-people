/**
 * The wording for a bill's stored lobbying count (Bill.lobbyingFirmCount).
 *
 * That number is the count of distinct registrant+client pairs whose Lobbying
 * Disclosure Act filings name the bill (lib/api/lda.ts) — i.e. lobbying
 * REGISTRATIONS. It used to be labelled "lobbying firms", which overstated it:
 * an organization that lobbies in-house is its own registrant, and one firm
 * working for five clients is five registrations, not one firm. Every place
 * that shows the count uses this so the label can't drift apart again.
 *
 * `partial` means the count is a floor ("at least N"), shown as "N+".
 */
export function lobbyingRegistrationsLabel(count: number, partial?: boolean | null): string {
  const plural = count !== 1 || !!partial
  return `${count}${partial ? '+' : ''} lobbying registration${plural ? 's' : ''}`
}
