-- AI linking of news stories to bills, shadow mode: the AI's pick is stored
-- in suggestedBillId and shown nowhere until reviewed. linkMethod records how
-- billId was set ('code' | 'title', later 'ai') so links can be audited.
ALTER TABLE "BillNewsArticle" ADD COLUMN IF NOT EXISTS "linkMethod" TEXT;
ALTER TABLE "BillNewsArticle" ADD COLUMN IF NOT EXISTS "suggestedBillId" TEXT;
ALTER TABLE "BillNewsArticle" ADD COLUMN IF NOT EXISTS "linkCheckedAt" TIMESTAMP(3);
