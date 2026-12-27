# syntax=docker/dockerfile:1
#
# Waypoint - Job Hunter - the web version, in Docker. Part 5 of making the app
# installable. Normally built and run by `docker compose up -d` (see
# docker-compose.yml and INSTALL.md), not by hand.
#
# The build is the desktop app's own: desktop/scripts/prepare-web.mjs makes the
# Next.js standalone server, the bundled scripts, the migrations and the PDF
# packages, trims what the server never loads, and refuses to continue if a
# .env or secret file got in. Only the files named in .dockerignore reach the
# build at all - no personal folder can.

# ---------------------------------------------------------------- build
FROM node:22-bookworm-slim AS build
# Prisma reads the OpenSSL version to pick its engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src

# The schema comes in with the lockfile: web's postinstall runs prisma generate.
COPY web/package.json web/package-lock.json web/
COPY web/prisma/schema.prisma web/prisma/
RUN cd web && npm ci --no-audit --no-fund

# node-postgres for the migrator - the only production dependency of desktop/.
COPY desktop/package.json desktop/package-lock.json desktop/
RUN cd desktop && npm ci --omit=dev --ignore-scripts --no-audit --no-fund

COPY web web
COPY desktop/scripts/prepare-web.mjs desktop/scripts/
RUN cd web && npx prisma generate
RUN node desktop/scripts/prepare-web.mjs

# --------------------------------------------------------------- runtime
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    # Docker sets HOSTNAME to the container id; Next listens on HOSTNAME.
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    JOBHUNTER_APP_DIR=/app \
    JOBHUNTER_SCRIPTS_DIR=/app/dist/scripts \
    # Everything the app saves: uploads, personal files, backups, settings,
    # and the key that encrypts stored AI API keys. One volume.
    JOBHUNTER_HOME=/data \
    LLM_SECRET_FILE=/data/.llm-secret \
    # No agent CLI is installed in the image, and the app never offers to start
    # one here (web/src/lib/agents/exec.ts). The MCP server still works.
    JOBHUNTER_NO_AGENT_CLI=1

WORKDIR /app
# The app itself is owned by root and read-only to the user it runs as; it
# writes only to /data and to Next's own cache.
COPY --from=build /src/desktop/build/web ./
COPY --from=build /src/desktop/node_modules ./migrator/node_modules
COPY desktop/src/migrate.js docker/start.mjs ./migrator/
RUN mkdir -p /data .next-desktop/cache \
 && chown node:node /data .next-desktop/cache

USER node
EXPOSE 3000
CMD ["node", "/app/migrator/start.mjs"]
