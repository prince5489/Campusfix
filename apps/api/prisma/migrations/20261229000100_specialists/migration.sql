ALTER TABLE "OrganizationMembership" ADD COLUMN "availableUntil" TIMESTAMP(3),
  ADD COLUMN "specialtyId" TEXT REFERENCES "TicketCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Only infer a trade when the existing department code matches it.
UPDATE "OrganizationMembership" m SET "specialtyId" = c."id"
FROM "Department" d JOIN "TicketCategory" c ON c."departmentId"=d."id", "Role" r
WHERE m."departmentId"=d."id" AND m."organizationId"=c."organizationId"
  AND r."id"=m."roleId" AND r."key"='TECHNICIAN'
  AND c."slug"=CASE d."code"
    WHEN 'ELEC' THEN 'electrical' WHEN 'PLUMB' THEN 'plumbing-water'
    WHEN 'IT' THEN 'network-it' WHEN 'HVAC' THEN 'hvac-ac'
    WHEN 'HK' THEN 'cleaning-sanitation' WHEN 'CIVIL' THEN 'furniture-civil'
    WHEN 'SEC' THEN 'security-safety' WHEN 'LAB' THEN 'lab-equipment'
    WHEN 'FOOD' THEN 'food' WHEN 'LAUNDRY' THEN 'laundry' END;
