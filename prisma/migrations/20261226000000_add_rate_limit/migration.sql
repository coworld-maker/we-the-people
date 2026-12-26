-- Shared usage counters (lib/rate-limit.ts). Without this table the app falls
-- back to per-instance counts, so code and migration can go out in any order.
CREATE TABLE IF NOT EXISTS "RateLimit" (
  "key"     TEXT NOT NULL,
  "count"   INTEGER NOT NULL,
  "resetAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);
CREATE INDEX IF NOT EXISTS "RateLimit_resetAt_idx" ON "RateLimit"("resetAt");
ALTER TABLE "RateLimit" ENABLE ROW LEVEL SECURITY;
