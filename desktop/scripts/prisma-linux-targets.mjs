/**
 * CI only, Linux only: add the common Linux engines to web/prisma/schema.prisma
 * before `prisma generate`, so the packaged app starts whichever OpenSSL the
 * user's distribution has (Prisma 6 picks its engine by OpenSSL at run time):
 * Debian/Ubuntu with OpenSSL 1.1 or 3, Fedora/RHEL with 1.1 or 3.
 *
 * Not committed to the schema, so a developer's `prisma generate` on Windows or
 * macOS downloads none of them. prepare-web copies every engine generated.
 * Run from the repo root: `node desktop/scripts/prisma-linux-targets.mjs`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TARGETS = ["native", "debian-openssl-1.1.x", "debian-openssl-3.0.x", "rhel-openssl-1.1.x", "rhel-openssl-3.0.x"];
const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "prisma", "schema.prisma");
const before = fs.readFileSync(file, "utf8");
if (/binaryTargets/.test(before)) {
  console.log("schema.prisma already names binaryTargets - left as it is.");
  process.exit(0);
}
const after = before.replace(
  /(provider\s*=\s*"prisma-client-js")/,
  `$1\n  binaryTargets = ${JSON.stringify(TARGETS).replace(/,/g, ", ")}`,
);
if (after === before) {
  console.error("No prisma-client-js generator found in schema.prisma.");
  process.exit(1);
}
fs.writeFileSync(file, after);
console.log(`schema.prisma: binaryTargets = ${TARGETS.join(", ")}`);
