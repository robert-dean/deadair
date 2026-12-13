---
paths:
    - 'apps/api/data/migrations/**/*.sql'
    - 'apps/api/.kysely-codegenrc.json'
    - 'apps/api/scripts/sync.enum.overrides.ts'
---

# Migrations

dbmate SQL under `apps/api/data/migrations`, schema `deadair`, each file with a `-- migrate:up` and a `-- migrate:down` section. Create one with `pnpm --filter @deadair/api migrate:create <snake_case_name>`, which names it `YYYYMMDDHHMMSS_<name>.sql`; never pick a number by hand. The files up to `0151` keep their four-digit names, and the timestamps sort after them. `apps/api/tests/data/migrations.version.test.ts` fails on a shared version, a four-digit name above `0151`, and a malformed timestamp.

- Why a timestamp: two branches written at once both took "the next free number", and dbmate treats a shared number as one migration, so a station that had run one skipped the other as applied (0047 shipped twice). A timestamp cannot collide.
- What it costs: dbmate applies every file it has not recorded, older or not, so two migrations from parallel branches can run in one order on the live station and the other on a database walked from zero. Never write a migration that depends on another branch's unmerged migration; if two must touch the same table in order, land the first before creating the second. The `generated` CI job fails a pull request whose new migration sorts before the newest one on main (`.github/scripts/migration.order.sh`); the fix is `migrate:create` again, so the file takes a fresh timestamp.
- Append only. Never edit a migration that has run: the live station applies each version once and skips it after that. A change to an existing table is a new file.
- Explain the why at the top of the up section, as the existing files do: what the column is for and what went wrong without it.
- After writing one, run `pnpm build:data` (migrate:up, then `sync:enum-overrides` and kysely-codegen) against a database migrated from this branch, and commit `apps/api/src/modules/data/db.ts` and `.kysely-codegenrc.json` with it. The `generated` CI job walks every migration from zero and fails on anything that moved.
- A worktree has no `apps/api/.env`. Migrate a scratch database, never the dev one, and probe the port before starting a throwaway container.
- An enum column (`ALTER TABLE ... ADD COLUMN x text not null default 'a' constraint ... check (x in (...))`) must appear in `.kysely-codegenrc.json` with its `Generated<>` wrapper when it has a default, or every insert has to name it. Check the key after `pnpm sync:enum-overrides`.
- A value list is written four times: the `.ck` contract, the CHECK constraint, the kysely override and `db.ts`. Widening one means widening all four; only the first two are type-checked against each other.
- The runtime role `app_user` has DML only. Grant what a new table needs the way the existing migrations do.
