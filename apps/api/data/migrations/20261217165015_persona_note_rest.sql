-- migrate:up

-- Soft decay for a character's notebook: which notes a break carried, and when a note was rested.
--
-- `persona_notes` only grows. The distil pass appends, the rotation decides which notes a break is
-- SHOWN, and the operator's reject and delete are the hard purge. Nothing decided what a character
-- stops being, and the loop that makes that matter is quiet: the pass reads what a character said,
-- what it said was written under the notes it already had, so a trait that lands early is
-- over-represented in the evidence for keeping it.
--
-- The signal that answers it is the operator's own opinion of the breaks a note was carried into,
-- and nothing recorded which those were. `forPrompt` and `markUsed` know the ids and the attempt row
-- is written later by somebody else, so the link has to be written onto the attempt.
--
-- An ARRAY on the attempt rather than a join table: the row is written once and never edited, the
-- list is at most `PERSONA_NOTE_LIMITS` long, and it is swept with the attempt (and with its rating)
-- by `render.prune_script_history`, which is exactly the lifetime the evidence should have. No
-- foreign key, for `persona_key`'s reason: a note deleted by the operator leaves an id that no longer
-- matches anything, which is harmless and is what the attempt actually carried. Null on every attempt
-- written before this, on every attempt whose writer never read the notebook, and on a deterministic
-- floor's attempt, so a dislike of a template break is never held against a note it did not use.
alter table deadair.script_history add column notebook_note_ids uuid[];

-- When the decay pass took a note out of the prompt, or null for a note in use.
--
-- A column rather than a fourth `state`, because resting is not the operator's verdict: `rejected`
-- is theirs, and a note the station rested is still `active` in the sense that matters to the
-- console, the unique index and a rollback. It is NOT deleted, and it is not an "already said, do not
-- repeat" line either: a rested note is simply not read into a prompt, so nothing tells the model
-- what it may not say. An operator setting the note's state or editing its words clears it.
alter table deadair.persona_notes add column rested_at timestamptz;

-- migrate:down

alter table deadair.persona_notes drop column if exists rested_at;
alter table deadair.script_history drop column if exists notebook_note_ids;
