-- migrate:up

-- Lists of artists a show can draw from, kept apart from its brief.
--
-- A brief was the only place an operator could say who a show is for, and it does that job badly: the
-- names are found in prose, case-sensitively and only among artists the library already holds, and a
-- show on three slots keeps three copies of them. On the live station, 2027-01-01, one brief's thirty
-- acts were 95% of that show's plays in four weeks. A list is named once, edited in one place and used
-- by any number of shows, and an act on it can be one the library has never held.
create table deadair.artist_lists (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- Present for the reason it is on every other station-owned table.
    station_key text not null default 'main',
    -- The operator's name for it, never said on air. Unique, because a schedule or backup file names a
    -- list by it: an id means nothing on another station.
    name text not null constraint artist_lists_name_check check (length(btrim(name)) between 1 and 120)
);

create unique index artist_lists_station_name_idx on deadair.artist_lists (station_key, lower(name));

select deadair.add_updated_at_trigger('deadair.artist_lists');

-- Who is on each list, in the order the operator wrote them. Names rather than artist ids, since an act
-- may be one the library does not hold yet. Rewritten whole on every save, as a festival's bill is.
create table deadair.artist_list_artists (
    list_id uuid not null references deadair.artist_lists (id) on delete cascade,
    position integer not null,
    artist text not null constraint artist_list_artists_artist_check check (length(btrim(artist)) between 1 and 200),

    primary key (list_id, position)
);

-- migrate:down

drop table if exists deadair.artist_list_artists;
drop table if exists deadair.artist_lists;
