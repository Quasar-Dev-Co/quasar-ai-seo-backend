-- CreateTable
CREATE TABLE "public"."UserWorkspaceSetting" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "autoUpdateReports" BOOLEAN NOT NULL DEFAULT true,
    "exportFormat" TEXT NOT NULL DEFAULT 'pdf',
    "compactMode" BOOLEAN NOT NULL DEFAULT false,
    "betaFeatures" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserWorkspaceSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserWorkspaceSetting_userId_key" ON "public"."UserWorkspaceSetting"("userId");

-- AddForeignKey
ALTER TABLE "public"."UserWorkspaceSetting" ADD CONSTRAINT "UserWorkspaceSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
