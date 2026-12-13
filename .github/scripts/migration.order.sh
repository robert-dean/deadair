#!/usr/bin/env bash
# Fails when a pull request adds a migration that sorts before the newest one already on main.
#
# Migrations are versioned by timestamp, taken when `migrate:create` ran, so a branch started on
# Monday and merged on Friday carries Monday's version. dbmate applies every file it has not
# recorded, older or not, so the live station would run it AFTER everything merged in between, while
# a database walked from zero runs it BEFORE them. Two orders for one set of files is the bug; this
# makes it a red check on the pull request instead, and the fix is to create the file again so it
# takes a fresh timestamp (`pnpm --filter @deadair/api migrate:create <name>`, then move the SQL).
#
# It compares against BASE, which in CI is the first parent of the merge commit a pull request is
# checked out as: main's tip when the run started, not when the branch was cut. A branch that is not
# up to date with main can still pass and then merge behind a newer migration; re-running the check
# after main moves, or requiring branches to be up to date, closes that. Run it by hand with
#
#     BASE=origin/main .github/scripts/migration.order.sh
#
# `--no-renames`, so renaming an existing migration shows as a new file and is checked like one.

set -euo pipefail

BASE="${BASE:-HEAD^1}"
HEAD_REF="${HEAD_REF:-HEAD}"
DIR=apps/api/data/migrations

if ! git rev-parse --verify --quiet "$BASE^{commit}" > /dev/null; then
    echo "::error::No base commit '$BASE' to compare against. The checkout needs fetch-depth: 2."
    exit 1
fi

newest=$(git ls-tree --name-only "$BASE" -- "$DIR/" | sed 's|.*/||' | grep '\.sql$' | LC_ALL=C sort | tail -n 1)
added=$(git diff --no-renames --diff-filter=A --name-only "$BASE" "$HEAD_REF" -- "$DIR/" | sed 's|.*/||' | grep '\.sql$' || true)

if [ -z "$added" ]; then
    echo "No new migrations."
    exit 0
fi

echo "Newest migration on the base: $newest"
failed=0
while IFS= read -r name; do
    if [[ "$name" > "$newest" ]]; then
        echo "ok: $name"
    else
        echo "::error file=$DIR/$name::$name sorts before $newest, which is already on main, so the live station and a fresh database would apply it in different orders. Create it again with migrate:create so it takes a fresh timestamp."
        failed=1
    fi
done <<< "$added"

exit "$failed"
