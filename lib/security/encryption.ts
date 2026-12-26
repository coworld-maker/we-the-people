import crypto from 'crypto'

const ALGORITHM = 'aes-256-gcm'

export interface EncryptedData {
  encrypted: string
  iv: string
  tag: string
}

/**
 * Field encryption (email, ZIP, vote reasoning) and the email lookup hash.
 *
 * Changing the key without losing data:
 *   1. Set ENCRYPTION_KEY_PREVIOUS to the old key and ENCRYPTION_KEY to the new
 *      one, then deploy. New data uses the new key; old data still opens.
 *   2. Let the nightly "Housekeeping" job (/api/cron/maintenance) run until its
 *      log says safeToRemovePreviousKey: true (normally the second night).
 *   3. Remove ENCRYPTION_KEY_PREVIOUS.
 *
 * Read from the environment on each call, not at import, so a missing key
 * fails the one operation that needs it with a clear message.
 */
function keyFrom(name: 'ENCRYPTION_KEY' | 'ENCRYPTION_KEY_PREVIOUS'): Buffer | null {
  const hex = process.env[name]?.trim()
  if (!hex) return null
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error(`${name} must be 64 hex characters (32 bytes)`)
  return Buffer.from(hex, 'hex')
}

function currentKey(): Buffer {
  const key = keyFrom('ENCRYPTION_KEY')
  if (!key) throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
  return key
}

function open(data: EncryptedData, key: Buffer): string {
  const tag = Buffer.from(data.tag, 'hex')
  // GCM accepts shortened tags, which are far easier to forge. Ours are always 16 bytes.
  if (tag.length !== 16) throw new Error('Bad authentication tag')
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(data.iv, 'hex'))
  decipher.setAuthTag(tag)
  return decipher.update(data.encrypted, 'hex', 'utf8') + decipher.final('utf8')
}

/** A separate key per purpose, so the hash key is never the encryption key itself. */
function derive(key: Buffer, purpose: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', key, Buffer.alloc(0), `democracy-unlocked:${purpose}`, 32))
}

const hmac = (key: Buffer, purpose: string, text: string) =>
  crypto.createHmac('sha256', derive(key, purpose)).update(text).digest('hex')

const normalize = (email: string) => email.trim().toLowerCase()

export class EncryptionService {
  static encrypt(text: string): EncryptedData {
    const iv = crypto.randomBytes(16)
    const cipher = crypto.createCipheriv(ALGORITHM, currentKey(), iv)
    const encrypted = cipher.update(text, 'utf8', 'hex') + cipher.final('hex')
    return { encrypted, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex') }
  }

  /** Opens data written with the current key or, during a changeover, the previous one. */
  static decrypt(data: EncryptedData): string {
    const current = currentKey()
    try {
      return open(data, current)
    } catch (e) {
      const previous = keyFrom('ENCRYPTION_KEY_PREVIOUS')
      if (!previous) throw e
      return open(data, previous)
    }
  }

  /** True when `data` opens with the current key, i.e. needs no re-encryption. */
  static isCurrent(data: EncryptedData): boolean {
    const key = currentKey()
    try { open(data, key); return true } catch { return false }
  }

  /**
   * The stored lookup value for an email. Keyed, because a plain hash of an
   * email can be reversed by hashing a list of known addresses.
   */
  static emailHash(email: string): string {
    return hmac(currentKey(), 'email-hash', normalize(email))
  }

  /**
   * Every value a row for this email could be stored under: the current keyed
   * hash, the previous key's, and the plain SHA-256 used before Dec 2026.
   * Look up with `emailHash: { in: ... }`; write only emailHash().
   */
  static emailHashCandidates(email: string): string[] {
    const plain = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
    const previous = keyFrom('ENCRYPTION_KEY_PREVIOUS')
    return [...new Set([
      this.emailHash(email),
      ...(previous ? [hmac(previous, 'email-hash', normalize(email))] : []),
      plain(normalize(email)),
      plain(email),
    ])]
  }

  /** Keyed, one-way label for a rate-limit bucket, so no IP or email is stored. */
  static bucketHash(text: string): string {
    return hmac(currentKey(), 'rate-limit', text).slice(0, 32)
  }

  static generateToken(bytes: number = 32): string {
    return crypto.randomBytes(bytes).toString('hex')
  }
}
