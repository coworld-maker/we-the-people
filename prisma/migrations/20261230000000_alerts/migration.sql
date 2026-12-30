-- Daily alerts in the bell: bills people follow, and their representatives' votes.
-- Only adds nullable columns and indexes: the code live before this keeps working.
-- Apply it BEFORE deploying the code that uses it (Prisma reads every column).

-- Where the member's saved ZIP is ('GA-5'), for alerts about how their members voted.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "alertPlace" TEXT;

-- The bill's status the follower already knows about. Null on follows made before
-- alerts existed: the first run records the status without announcing it.
ALTER TABLE "BillFollow" ADD COLUMN IF NOT EXISTS "seenStatus" TEXT;

-- What the alert is about, so a re-run can't send it to the same person twice.
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
