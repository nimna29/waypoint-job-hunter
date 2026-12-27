/**
 * Bring the desktop app's database up to the schema it ships with.
 *
 * `prisma migrate deploy` needs the Prisma CLI and its schema engine, which the
 * packaged app does not carry. This does the same job for the case that
 * matters - apply each migration.sql in prisma/migrations that has not run
 * yet - and records it in Prisma's own `_prisma_migrations` table, with the
 * same checksum (sha256 of the file), so the Prisma CLI pointed at the same
 * database later sees exactly what it would have written itself.
 *
 * Differences from Prisma, both deliberate:
 *   - each migration runs inside a transaction, so a failure leaves the schema
 *     as it was rather than half-applied;
 *   - a migration whose file changed after it was applied is logged, not fatal.
 *     Refusing to open would lock the user out of their own data.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const TABLE_DDL = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum"              VARCHAR(64) NOT NULL,
    "finished_at"           TIMESTAMPTZ,
    "migration_name"        VARCHAR(255) NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        TIMESTAMPTZ,
    "started_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count"   INTEGER NOT NULL DEFAULT 0
)`;

/** Create the database if it does not exist yet. */
export async function ensureDatabase({ port, user, password, database }) {
  const c = new pg.Client({ host: "127.0.0.1", port, user, password, database: "postgres" });
  await c.connect();
  try {
    const r = await c.query("select 1 from pg_database where datname = $1", [database]);
    if (!r.rowCount) await c.query(`CREATE DATABASE ${c.escapeIdentifier(database)}`);
  } finally {
    await c.end();
  }
}

/** Apply every pending migration. Returns the names applied. */
export async function migrate({ connection, migrationsDir, log }) {
  const dirs = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(migrationsDir, d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();

  const c = new pg.Client(connection);
  await c.connect();
  const applied = [];
  try {
    await c.query(TABLE_DDL);
    const rows = (
      await c.query(`select migration_name, checksum, finished_at, rolled_back_at from "_prisma_migrations"`)
    ).rows;

    const failed = rows.find((r) => !r.finished_at && !r.rolled_back_at);
    if (failed) {
      throw new Error(
        `The database update "${failed.migration_name}" failed earlier and was never finished. ` +
          `Restore a backup, or mark it rolled back, before the app can open.`,
      );
    }

    for (const name of dirs) {
      const sql = fs.readFileSync(path.join(migrationsDir, name, "migration.sql"));
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      const done = rows.find((r) => r.migration_name === name && r.finished_at && !r.rolled_back_at);
      if (done) {
        if (done.checksum !== checksum) log(`Note: migration ${name} has changed since it was applied.`);
        continue;
      }

      log(`Applying database update ${name}`);
      const id = crypto.randomUUID();
      await c.query(`insert into "_prisma_migrations" (id, checksum, migration_name, started_at) values ($1, $2, $3, now())`, [
        id,
        checksum,
        name,
      ]);
      try {
        await c.query("BEGIN");
        await c.query(sql.toString("utf8"));
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        const msg = e instanceof Error ? e.message : String(e);
        await c.query(`update "_prisma_migrations" set logs = $2, rolled_back_at = now() where id = $1`, [id, msg]);
        throw new Error(`Database update ${name} failed, and nothing was changed: ${msg}`);
      }
      await c.query(`update "_prisma_migrations" set finished_at = now(), applied_steps_count = 1 where id = $1`, [id]);
      applied.push(name);
    }
  } finally {
    await c.end();
  }
  return applied;
}
