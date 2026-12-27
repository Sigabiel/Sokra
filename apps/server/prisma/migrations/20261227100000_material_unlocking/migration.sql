-- Modules from lecture material now unlock concepts one by one, like research modules (data only).
-- The same rules as setUnlocking in apps/server/src/lectures/states.ts: a concept in rotation that was
-- not learned in Sokra yet goes back to "not covered" and its cards wait (suspended). Learned means a
-- card of it was reviewed, or a card from a study session was accepted. Nothing is deleted, and
-- switching it off in Module settings puts every concept back into the rotation.

UPDATE "ModuleTerm" SET "state" = 'not_covered'
WHERE "state" = 'in_rotation'
  AND EXISTS (
    SELECT 1 FROM "ModuleOutlineNode" n JOIN "Module" m ON m."id" = n."moduleId"
    WHERE n."id" = "ModuleTerm"."outlineNodeId" AND n."deletedAt" IS NULL
      AND m."kind" = 'material' AND m."unlocking" = false
  )
  AND NOT EXISTS (
    SELECT 1 FROM "Card" c JOIN "ModuleOutlineNode" n ON n."moduleId" = c."moduleId"
    WHERE n."id" = "ModuleTerm"."outlineNodeId" AND c."conceptId" = "ModuleTerm"."conceptId"
      AND c."deletedAt" IS NULL
      AND (
        EXISTS (SELECT 1 FROM "ReviewEvent" r WHERE r."cardId" = c."id")
        OR (c."status" = 'active' AND EXISTS (
          SELECT 1 FROM "Session" s WHERE s."id" = c."sessionId" AND s."kind" = 'study'
        ))
      )
  );

-- Cards follow: suspended when their concept has terms in the module and none is in rotation.
UPDATE "Card" SET "status" = 'suspended'
WHERE "deletedAt" IS NULL AND "status" = 'active' AND "conceptId" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "Module" m
    WHERE m."id" = "Card"."moduleId" AND m."kind" = 'material' AND m."unlocking" = false
  )
  AND EXISTS (
    SELECT 1 FROM "ModuleTerm" t JOIN "ModuleOutlineNode" n ON n."id" = t."outlineNodeId"
    WHERE t."conceptId" = "Card"."conceptId" AND n."moduleId" = "Card"."moduleId"
      AND t."deletedAt" IS NULL AND n."deletedAt" IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ModuleTerm" t JOIN "ModuleOutlineNode" n ON n."id" = t."outlineNodeId"
    WHERE t."conceptId" = "Card"."conceptId" AND n."moduleId" = "Card"."moduleId"
      AND t."deletedAt" IS NULL AND n."deletedAt" IS NULL AND t."state" = 'in_rotation'
  );

-- Last, since the statements above pick the modules by it.
UPDATE "Module" SET "unlocking" = true WHERE "kind" = 'material';
