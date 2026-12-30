-- The weekly email is opt-in. Accounts used to be signed up on creation, with no
-- record of anyone choosing it.
-- Apply it BEFORE deploying the code that uses it (Prisma reads every column).

-- When the member last answered yes or no. Null: never asked, so the dashboard asks.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailChoiceAt" TIMESTAMP(3);

ALTER TABLE "User" ALTER COLUMN "emailNotifications" SET DEFAULT false;

-- Turn it off for everyone who never chose. Safe to re-run: a recorded yes is kept.
UPDATE "User" SET "emailNotifications" = false
WHERE "emailChoiceAt" IS NULL AND "emailNotifications";
