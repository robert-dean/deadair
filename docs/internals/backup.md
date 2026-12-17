# Internals: the station as one file

How everything an operator wrote leaves a station as one file and comes back in: the `backup` module,
the document, the order it lands in, and why its preview is the import itself. The design, and the
argument for building this rather than documenting `pg_dump`, is
[backup-and-restore](https://github.com/robert-dean/deadair/discussions/6). This file is what was
built from it and where the build departed from it.

Every paragraph here records a decision and the reason the obvious alternative lost. The
always-loaded index is [`CLAUDE.md`](../../CLAUDE.md).

## What it is for, and what it is not

For disaster recovery of ONE install, `pg_dump deadair` plus a copy of the media tree is strictly
better than anything here and already works. A backup is for the two things a dump cannot do: moving
what an operator wrote onto a different install, whose catalog ids are all different, and sharing a
piece of it. So the file carries only what was authored. Records, their measurements and their audio
are regenerable and never in it. History (plays, scripts, a character's notebook) is out, so a
character that moves arrives with its sheet and its stories and no memory. Sign-ins, permissions,
sessions and the running order are never in it; onboarding is the restore path for identity.

## A backup is the parts' own files, side by side

`StationBackup` (`format: deadair.backup`, `version: 1`) holds, per part, the file that part already
exports on its own: `PersonaFile`, a `PlaylistFile` per playlist, `BreakKindFile`, `TopicPack`,
`ClockPack`, `SchedulePack` and `OccasionPack`. The module owns no table and no rule. Export calls
each part's own export; import calls each part's own import, one after another, inside the request's
one transaction, so it is all or nothing.

What that buys is that every part's rules hold here because they are the same code. A key match is not
consent, so a character or a break kind this station already holds is skipped, never rewritten (the
backup names nothing to `replace`). What an import adds that has an off switch lands switched off, as
it does through each part's own Import. An unresolvable subject refuses its band. None of that is
restated in `modules/backup`, and a part whose rule changes changes the backup with it. A part's file
copied out of a backup imports through that part's own console as well.

`include` (on the export and on both import verbs) names the parts to take; absent is every part.

## The order is the references

`BACKUP_SECTIONS` in `backup.file.ts` is the order an import writes in, and the export writes in the
same order so a file reads the way it lands: subjects before the clock, whose bands name one;
characters and playlists before the schedule, whose shows name a host by key and a playlist by name;
the schedule last, because nothing names a show. `backup.file.test.ts` holds those three edges.

## The preview IS the import, rolled back

The design asks for a dry run "keyed exactly the way the real pass will key it, by the same code". A
preview built from each part's own planner cannot give that once parts depend on each other: every
planner reads the station as it stands, so a show whose host is a character the same file creates
previews as "host missing, cleared" and imports with its host. So `BackupDryRun` runs the import
inside `savepoint backup_preview` and rolls back to it, and the preview answers with whatever the
import reported. It is the same code on the same rows.

Two things go back with the savepoint. The rows, which Postgres takes back. And the follow-ups those
writes registered on `AfterCommit` (a settings reload, a plugin reinit, a catalog refresh), which
nothing else would: `AfterCommit.checkpoint` / `discardSince` exist for this and nothing else. A part
whose import grows a side effect that is neither a row nor an `AfterCommit` task (a `StationBus`
publish, an in-memory cache written inline) would leak out of a preview, so that is the thing to check
when a part's importer changes. Today the importers log, and the playlist import's log line says it
imported a playlist on a preview too.

## Playlists are skipped by name

A playlist import is a clone and never a merge, by migration 0005's own rule, so importing the same
backup twice would clone every playlist twice. And a show finds its playlist by a name exactly one
playlist here has, so the second copy would also unhook every show that named it. So the backup skips
a playlist whose name (trimmed, any case) the station already held when the import began. That is the
one thing the backup adds to a part's own import. Two playlists of one name in the file both land, as
they were.

## Merge only

An import adds what is new and leaves what is here alone. Replacing a station from a file (deleting
the parts in scope and writing the file, which the design calls the recovery verb and puts behind an
off-air guard) is not built.
