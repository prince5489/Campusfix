CREATE TYPE "OwnerRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TABLE "OwnerRequest" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "placeType" TEXT NOT NULL,
  "status" "OwnerRequestStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "organizationId" TEXT UNIQUE REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "joinQr" TEXT
);
CREATE INDEX "OwnerRequest_status_createdAt_idx" ON "OwnerRequest"("status", "createdAt");
