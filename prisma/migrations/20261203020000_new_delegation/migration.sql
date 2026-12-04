-- "Meet your new delegation": who is new to their chamber, and which Congress
-- a subscriber was last sent the email for. Filled by the nightly rep sync.
ALTER TABLE "Representative" ADD COLUMN IF NOT EXISTS "firstYearInChamber" INTEGER;
ALTER TABLE "DigestSubscriber" ADD COLUMN IF NOT EXISTS "welcomedCongress" INTEGER;
