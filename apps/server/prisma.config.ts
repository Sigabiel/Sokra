import { defineConfig } from "prisma/config";
import { databaseUrl, resolveDataDir } from "./src/config.ts";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: databaseUrl(resolveDataDir()) },
});
