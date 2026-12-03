-- lobbyingFirmCount is a floor when the sync's page budget ran out (e.g. H.R. 1,
-- whose search also returns every H.R. 1xxx filing). The UI shows it as "N+".
ALTER TABLE "Bill" ADD COLUMN IF NOT EXISTS "lobbyingCountPartial" BOOLEAN NOT NULL DEFAULT false;
