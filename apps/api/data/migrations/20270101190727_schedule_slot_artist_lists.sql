-- migrate:up

-- The artist lists a slot's show plays from.
--
-- A table of its own rather than a list of ids on the slot, on `schedule_slot_hosts`' argument: a row can
-- carry a foreign key, so deleting a list or a slot takes the tie with it instead of leaving an id that
-- names nothing. A show whose list is removed carries on with its brief and its other lists.
create table deadair.schedule_slot_artist_lists (
    slot_id uuid not null references deadair.schedule_slots (id) on delete cascade,
    list_id uuid not null references deadair.artist_lists (id) on delete cascade,
    -- The order the operator picked them in, kept so the slot reads back as it was written. The lists are
    -- merged into one pool, so nothing is preferred for coming first.
    position integer not null,

    primary key (slot_id, list_id)
);

-- Which shows use a list, and the cascade from a removed one.
create index schedule_slot_artist_lists_list_idx on deadair.schedule_slot_artist_lists (list_id);

-- migrate:down

drop table if exists deadair.schedule_slot_artist_lists;
