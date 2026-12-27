/**
 * The Docker image's entry point: wait for the database, apply any pending
 * migration, then start the web server. Part 5 of making Waypoint
 * installable - `docker compose up -d` and open http://localhost:37372.
 *
 * Migrations go through desktop/src/migrate.js, the same migrator the desktop
 * app uses: Prisma's own `_prisma_migrations` table and checksums, each
 * migration in a transaction, and no Prisma CLI or schema engine in the image.
 */
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrate } from "./migrate.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = process.env.JOBHUNTER_APP_DIR || path.resolve(HERE, "..");
const log = (m) => console.log(`[job-hunter] ${m}`);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[job-hunter] DATABASE_URL is not set.");
  process.exit(1);
}
// Prisma's ?schema=public means nothing to node-postgres.
const connection = { connectionString: url.split("?")[0] };

// The database container can take a few seconds to accept connections, longer
// on its very first start while it initialises its volume.
for (let attempt = 1; ; attempt++) {
  const c = new pg.Client(connection);
  try {
    await c.connect();
    await c.end();
    break;
  } catch (e) {
    await c.end().catch(() => {});
    if (attempt === 60) {
      console.error(`[job-hunter] The database did not answer after 2 minutes: ${e.message}`);
      process.exit(1);
    }
    if (attempt === 1) log("Waiting for the database...");
    await sleep(2000);
  }
}

const applied = await migrate({ connection, migrationsDir: path.join(APP, "prisma", "migrations"), log });
log(applied.length ? `Applied ${applied.length} database update(s): ${applied.join(", ")}` : "Database is up to date.");

log(`Starting on port ${process.env.PORT || 3000}.`);
process.chdir(APP);
await import(path.join(APP, "server.js"));
