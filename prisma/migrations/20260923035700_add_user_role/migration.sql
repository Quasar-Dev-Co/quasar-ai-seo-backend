-- CreateEnum
CREATE TYPE "public"."UserRole" AS ENUM ('user', 'super');

-- AlterTable
ALTER TABLE "public"."User" ADD COLUMN "role" "public"."UserRole" NOT NULL DEFAULT 'user';

-- Set the current main account
UPDATE "public"."User" SET "role" = 'super' WHERE "email" = 'info.pravas.cs@gmail.com';
