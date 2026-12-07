-- When this account holder was last sent the weekly digest. Lets a re-run of
-- the digest skip people already sent this week (ZIP subscribers already have
-- DigestSubscriber.lastSentAt); without it a retry double-sends.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "digestSentAt" TIMESTAMP(3);
