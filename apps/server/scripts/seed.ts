/** Adds the example module "Analysis II" to the database in ~/.sokra (or SOKRA_DATA_DIR). Safe to run twice. */
import { resolveDataDir } from "../src/config.ts";
import { openData } from "../src/db.ts";
import { seedExample } from "../src/seed.ts";

const data = openData(resolveDataDir());
await seedExample(data);
await data.db.$disconnect();
console.log("Example module Analysis II is in the database.");
