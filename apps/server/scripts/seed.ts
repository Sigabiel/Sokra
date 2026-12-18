/** Adds the example module "Analysis II" to the local user's workspace in ~/.sokra (or SOKRA_DATA_DIR). Safe to run twice. */
import { resolveDataDir } from "../src/config.ts";
import { loadDeviceId, openData } from "../src/db.ts";
import { localUserId, migrateWorkspace, workspaceDir } from "../src/layout.ts";
import { seedExample } from "../src/seed.ts";

const dataDir = resolveDataDir();
const userId = localUserId(dataDir);
migrateWorkspace(dataDir, userId);
const data = openData(workspaceDir(dataDir, userId), loadDeviceId(dataDir));
await seedExample(data);
await data.db.$disconnect();
console.log("Example module Analysis II is in the local user's workspace.");
