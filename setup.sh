#!/bin/bash

# Democracy Unlocked: first-time local setup. Run with: bash setup.sh
# Safe to run again: it never overwrites .env.local and never touches a database.

set -euo pipefail
cd "$(dirname "$0")"

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" != "24" ]; then
    echo "Node.js 24 is required. You have $(node -v)."
    exit 1
fi

echo "Installing dependencies..."
npm ci   # also generates the Prisma client

if [ ! -f .env.local ]; then
    random_key() { node -p 'require("crypto").randomBytes(32).toString("hex")'; }
    (
        umask 077   # it will hold keys, so only you can read it
        cat > .env.local <<EOF
# Your own development database, never the live one
DATABASE_URL=""

# clerk.com: use a development application
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=""
CLERK_SECRET_KEY=""

# Free at api.data.gov
CONGRESS_API_KEY=""

# Optional: AI features
ANTHROPIC_API_KEY=""

# Generated for this computer only
ENCRYPTION_KEY="$(random_key)"
CRON_SECRET="$(random_key)"
EOF
    )
    echo "Created .env.local."
fi

if ! grep -Eq '^DATABASE_URL="?postgres(ql)?://' .env.local; then
    echo ""
    echo "Fill in the blank values in .env.local, then run this again."
    echo "DATABASE_URL must start with postgresql:// (a free Supabase project works)."
    exit 1
fi

# Prisma's own migration commands don't work here; see docs/RUNBOOK.md.
# The URL is a placeholder: this step connects to nothing.
SQL_DIR=$(mktemp -d)
echo 'export default { datasource: { url: "postgresql://x:x@127.0.0.1:1/x" } }' > "$SQL_DIR/prisma.config.mjs"
npx prisma migrate diff --config "$SQL_DIR/prisma.config.mjs" --from-empty \
    --to-schema prisma/schema.prisma --script > "$SQL_DIR/schema.sql"
if ! grep -q 'CREATE TABLE' "$SQL_DIR/schema.sql"; then
    echo "Couldn't generate the database schema."
    exit 1
fi

cat <<EOF

Almost done. Next:

1. If your development database is empty, create its tables: paste this file into
   its SQL editor and run it once.
   $SQL_DIR/schema.sql

2. Start the site, then open http://localhost:3000
   npm run dev

3. Load some bills, using the CRON_SECRET value from .env.local:
   curl -X POST -H "x-sync-secret: <CRON_SECRET>" http://localhost:3000/api/sync

Use made-up personal data only. More in CONTRIBUTING.md.
EOF
