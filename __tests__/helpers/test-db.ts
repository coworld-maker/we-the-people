/**
 * A throwaway Postgres (PGlite, in this process) built from schema.prisma, for
 * tests that need real database behaviour. Nothing leaves the machine.
 * Call before importing anything that imports '@/lib/prisma'.
 *
 * PGlite comes with the `prisma` package, so there is nothing extra to install.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { Pool } from 'pg'

const ROOT = path.resolve(__dirname, '../..')

/** The whole schema as SQL. Prisma only needs a URL to exist, not to work. */
function schemaSql(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'du-schema-'))
  const schema = path.join(ROOT, 'prisma/schema.prisma')
  try {
    const config = path.join(dir, 'prisma.config.mjs')
    writeFileSync(config, `export default ${JSON.stringify({ schema, datasource: { url: 'postgresql://x:x@127.0.0.1:1/x' } })}`)
    return execFileSync(
      path.join(ROOT, 'node_modules/.bin/prisma'),
      ['migrate', 'diff', '--config', config, '--from-empty', '--to-schema', schema, '--script'],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })
}

export async function startTestDb() {
  const db = await PGlite.create()
  await db.exec(schemaSql())
  const port = await freePort()
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' })
  await server.start()
  // PGlite is a single session, so one connection. lib/prisma.ts picks this pool up.
  const pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 1 })
  ;(globalThis as unknown as { pool: Pool }).pool = pool
  return { db, stop: async () => { await pool.end(); await server.stop(); await db.close() } }
}
