-- migrate:up

-- What an admin did to somebody's account, and who did it.
--
-- Resetting a person's second step, switching them off or back on, changing their role and signing
-- them out everywhere all left nothing behind that said an admin had done it. `actor_session_events`
-- records the sessions ending, but as a plain `logout` with no name beside it, and a role change
-- left only the new tuple's `created_by` with nothing for the role it replaced. So "who reset my
-- authenticator" had no answer, which is the question an account that was taken over through
-- somebody's admin account most needs answered.
--
-- Not `station_events`, although it has an `actor_id` for operator actions: the activity feed it
-- feeds is readable by every listener, and its rows are swept after the activity retention. A
-- record of what was done to people is for those who can manage people, and is kept.
--
-- Append-only, like the other event tables: no `updated_at`, no update path, never pruned.
create table deadair.user_audit_events (
    created_at timestamptz not null default now(),
    id uuid not null default gen_random_uuid() primary key,
    -- The admin who acted. `set null` rather than cascade: it happened whether or not that account
    -- still exists.
    actor_id uuid references deadair.actors (id) on delete set null,
    -- Whose account it was done to.
    subject_id uuid not null references deadair.actors (id) on delete cascade,
    action text not null constraint user_audit_events_action_check check (
        action in ('role_changed', 'deactivated', 'reactivated', 'signed_out', 'mfa_reset')
    ),
    -- The structured half: the role before and after, how many factors were removed. JSON-safe.
    detail jsonb,
    -- Where the request came from, as the rate limiter sees it.
    ip text
);

-- A person's own history, newest first, which is the one read.
create index user_audit_events_subject_idx on deadair.user_audit_events (subject_id, created_at desc, id desc);

-- migrate:down

drop table if exists deadair.user_audit_events;
