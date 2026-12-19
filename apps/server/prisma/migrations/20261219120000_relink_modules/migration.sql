-- Repair: restore module links that the migration runner cleared.
-- Until now the runner applied migrations with foreign keys on, so a migration that rebuilt the
-- Module table set Document.moduleId, Session.moduleId and Card.moduleId to NULL. Each link is
-- restored from data that still names the module. Rows that were never in a module have none of
-- it (sections link to an outline node only within the document's own module), so they stay as they are.

-- Documents: from their sections that are linked to the outline.
UPDATE "Document" SET "moduleId" = (
    SELECT n."moduleId" FROM "Section" s
    JOIN "ModuleOutlineNode" n ON n."id" = s."outlineNodeId"
    WHERE s."documentId" = "Document"."id"
    GROUP BY n."moduleId" ORDER BY COUNT(*) DESC LIMIT 1
) WHERE "moduleId" IS NULL;

-- Sessions: from the outline node they were opened on.
UPDATE "Session" SET "moduleId" = (
    SELECT n."moduleId" FROM "ModuleOutlineNode" n WHERE n."id" = "Session"."outlineNodeId"
) WHERE "moduleId" IS NULL AND "outlineNodeId" IS NOT NULL;

-- Cards: from their concept context, their source section's document, or their session.
UPDATE "Card" SET "moduleId" = COALESCE(
    (SELECT c."moduleId" FROM "ConceptContext" c WHERE c."id" = "Card"."conceptContextId"),
    (SELECT d."moduleId" FROM "Section" s JOIN "Document" d ON d."id" = s."documentId" WHERE s."id" = "Card"."sourceSectionId"),
    (SELECT se."moduleId" FROM "Session" se WHERE se."id" = "Card"."sessionId")
) WHERE "moduleId" IS NULL;

-- Sessions without an outline node: from the cards they produced.
UPDATE "Session" SET "moduleId" = (
    SELECT c."moduleId" FROM "Card" c
    WHERE c."sessionId" = "Session"."id" AND c."moduleId" IS NOT NULL
    GROUP BY c."moduleId" ORDER BY COUNT(*) DESC LIMIT 1
) WHERE "moduleId" IS NULL;

-- Documents with no linked section: from cards made from their sections.
UPDATE "Document" SET "moduleId" = (
    SELECT c."moduleId" FROM "Card" c JOIN "Section" s ON s."id" = c."sourceSectionId"
    WHERE s."documentId" = "Document"."id" AND c."moduleId" IS NOT NULL
    GROUP BY c."moduleId" ORDER BY COUNT(*) DESC LIMIT 1
) WHERE "moduleId" IS NULL;
