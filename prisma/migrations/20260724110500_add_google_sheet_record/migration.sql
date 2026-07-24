-- CreateTable
CREATE TABLE "public"."GoogleSheetRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "spreadsheetId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "spreadsheetUrl" TEXT NOT NULL,
    "sheetTabName" TEXT NOT NULL DEFAULT 'Tasks',
    "locale" TEXT NOT NULL DEFAULT 'en_US',
    "timeZone" TEXT NOT NULL DEFAULT 'UTC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleSheetRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoogleSheetRecord_spreadsheetId_key" ON "public"."GoogleSheetRecord"("spreadsheetId");

-- CreateIndex
CREATE INDEX "GoogleSheetRecord_userId_idx" ON "public"."GoogleSheetRecord"("userId");

-- AddForeignKey
ALTER TABLE "public"."GoogleSheetRecord" ADD CONSTRAINT "GoogleSheetRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
