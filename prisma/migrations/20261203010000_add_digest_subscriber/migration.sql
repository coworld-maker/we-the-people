-- Weekly digest signup with ZIP + email only, no account. See schema.prisma.
CREATE TABLE IF NOT EXISTS "DigestSubscriber" (
  "id"             TEXT NOT NULL,
  "emailEncrypted" TEXT NOT NULL,
  "emailIv"        TEXT NOT NULL,
  "emailTag"       TEXT NOT NULL,
  "emailHash"      TEXT NOT NULL,
  "zip"            TEXT NOT NULL,
  "state"          TEXT NOT NULL,
  "district"       TEXT,
  "confirmToken"   TEXT,
  "confirmedAt"    TIMESTAMP(3),
  "unsubToken"     TEXT NOT NULL,
  "lastSentAt"     TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DigestSubscriber_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DigestSubscriber_emailHash_key" ON "DigestSubscriber"("emailHash");
CREATE UNIQUE INDEX IF NOT EXISTS "DigestSubscriber_confirmToken_key" ON "DigestSubscriber"("confirmToken");
CREATE UNIQUE INDEX IF NOT EXISTS "DigestSubscriber_unsubToken_key" ON "DigestSubscriber"("unsubToken");
CREATE INDEX IF NOT EXISTS "DigestSubscriber_confirmedAt_idx" ON "DigestSubscriber"("confirmedAt");
-- Not reachable through Supabase's public API; the app connects as the owner.
ALTER TABLE "DigestSubscriber" ENABLE ROW LEVEL SECURITY;
