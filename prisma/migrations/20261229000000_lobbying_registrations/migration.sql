-- Names behind each bill's lobbying count, and each member's top donor employers,
-- so pages read them from here instead of calling two outside APIs per render.
-- Only adds things: the code live before this migration keeps working with it.
-- Apply it BEFORE deploying the code that uses it (Prisma reads every column).
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "lobbyingCheckedAt" TIMESTAMP(3);

ALTER TABLE "Representative" ADD COLUMN IF NOT EXISTS "topEmployers" JSONB;
ALTER TABLE "Representative" ADD COLUMN IF NOT EXISTS "topEmployersCycle" TEXT;
ALTER TABLE "Representative" ADD COLUMN IF NOT EXISTS "topEmployersAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "LobbyingRegistration" (
  "id"           TEXT NOT NULL,
  "billId"       TEXT NOT NULL,
  "registrant"   TEXT NOT NULL,
  "client"       TEXT NOT NULL,
  "snippet"      TEXT NOT NULL,
  "periods"      INTEGER NOT NULL DEFAULT 1,
  "latestPeriod" TEXT,
  "filingUrl"    TEXT,
  CONSTRAINT "LobbyingRegistration_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LobbyingRegistration_billId_fkey" FOREIGN KEY ("billId")
    REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LobbyingRegistration_billId_registrant_client_key"
  ON "LobbyingRegistration"("billId", "registrant", "client");
ALTER TABLE "LobbyingRegistration" ENABLE ROW LEVEL SECURITY;
