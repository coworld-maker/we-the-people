/**
 * "From the Constitution" — one verbatim line per week, rotating. Founding
 * text only: choosing a living person's quote is itself a partisan act, so
 * the digest never does. Text as in the National Archives transcription.
 */
export const CONSTITUTION_LINES: ReadonlyArray<{ text: string; cite: string }> = [
  { cite: 'Article I, Section 5', text: 'Each House shall keep a Journal of its Proceedings, and from time to time publish the same, excepting such Parts as may in their Judgment require Secrecy; and the Yeas and Nays of the Members of either House on any question shall, at the Desire of one fifth of those Present, be entered on the Journal.' },
  { cite: 'Article I, Section 1', text: 'All legislative Powers herein granted shall be vested in a Congress of the United States, which shall consist of a Senate and House of Representatives.' },
  { cite: 'Article I, Section 7', text: 'All Bills for raising Revenue shall originate in the House of Representatives; but the Senate may propose or concur with Amendments as on other Bills.' },
  { cite: 'Article I, Section 9', text: 'No Money shall be drawn from the Treasury, but in Consequence of Appropriations made by Law; and a regular Statement and Account of the Receipts and Expenditures of all public Money shall be published from time to time.' },
  { cite: 'Amendment I', text: 'Congress shall make no law respecting an establishment of religion, or prohibiting the free exercise thereof; or abridging the freedom of speech, or of the press; or the right of the people peaceably to assemble, and to petition the Government for a redress of grievances.' },
  { cite: 'Article I, Section 2', text: 'The House of Representatives shall be composed of Members chosen every second Year by the People of the several States.' },
  { cite: 'Article I, Section 5', text: 'Each House may determine the Rules of its Proceedings, punish its Members for disorderly Behaviour, and, with the Concurrence of two thirds, expel a Member.' },
  { cite: 'Preamble', text: 'We the People of the United States, in Order to form a more perfect Union, establish Justice, insure domestic Tranquility, provide for the common defence, promote the general Welfare, and secure the Blessings of Liberty to ourselves and our Posterity, do ordain and establish this Constitution for the United States of America.' },
]

/** Same line for everyone in a given week; advances one line per week. */
export function constitutionLineFor(d: Date = new Date()): { text: string; cite: string } {
  const week = Math.floor(d.getTime() / (7 * 24 * 3600_000))
  return CONSTITUTION_LINES[week % CONSTITUTION_LINES.length]
}
