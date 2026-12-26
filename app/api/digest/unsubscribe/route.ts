// Public: unsubscribe from the account-free digest.
// GET is the footer link. It shows a button and changes nothing, because mail
// scanners open every link in a message and would unsubscribe people who never
// clicked. POST does the work: from that button, or as RFC 8058 one-click
// (List-Unsubscribe-Post) from Gmail/Apple Mail.
// The row is deleted, so the encrypted email is gone too.
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'

const validToken = (token: string) => /^[a-f0-9]{48}$/.test(token)
const status = (req: Request, s: 'unsubscribed' | 'invalid') =>
  NextResponse.redirect(new URL(`/digest?status=${s}`, req.url), 303)

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? ''
  const found = validToken(token)
    && await prisma.digestSubscriber.findUnique({ where: { unsubToken: token }, select: { id: true } })
  if (!found) return status(req, 'invalid')

  // The token is 48 hex characters (checked above), so it is safe in the markup.
  return new NextResponse(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Unsubscribe | Democracy Unlocked</title>
<style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#0f172a;background:#f8fafc}
main{max-width:28rem;margin:15vh auto 0;padding:0 1.25rem}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .5rem}
button{font:inherit;font-weight:600;color:#fff;background:#0a2463;border:0;border-radius:.5rem;padding:.75rem 1.25rem;cursor:pointer}
a{color:#0a2463}
</style>
</head>
<body><main>
<h1>Stop the weekly digest?</h1>
<p>We’ll delete your email address and send nothing more.</p>
<form method="post" action="/api/digest/unsubscribe?token=${token}">
<input type="hidden" name="page" value="1">
<button type="submit">Unsubscribe</button>
</form>
<p><a href="/">Keep my subscription</a></p>
</main></body>
</html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? ''
  const { count } = validToken(token)
    ? await prisma.digestSubscriber.deleteMany({ where: { unsubToken: token } })
    : { count: 0 }
  const fromPage = (await req.formData().catch(() => null))?.get('page') === '1'
  if (fromPage) return status(req, count > 0 ? 'unsubscribed' : 'invalid')
  return NextResponse.json({ ok: true })
}
