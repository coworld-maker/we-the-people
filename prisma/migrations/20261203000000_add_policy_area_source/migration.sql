-- Where a bill's policyArea came from: 'congress' (Library of Congress, via
-- the Congress.gov sync) or 'ai' (the admin "categorize uncategorized" tool).
-- AI guesses used to sit in the same column as the official term with nothing
-- to tell them apart. NULL = written before this column existed (unknown).
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "policyAreaSource" TEXT;
