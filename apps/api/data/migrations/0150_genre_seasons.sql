-- migrate:up

-- A season: a lean toward some genres that comes round by itself every year, on a range of days.
--
-- The genre steer (`genre_steers`, 0069) is the right weight for "Christmas music in December", but
-- it lasts a number of hours, 24 at most, so a month of it was somebody setting it again every day.
-- A special on December's dates is a show, and it REPLACES the weekly shows for its hours rather than
-- flavouring them, so every show would have needed a December copy that drifts from the original.
-- And an occasion is one day, of which only the first match counts, so a lean on one would vanish on
-- any December day another occasion is listed above it. A season is the steer's lean with the
-- never-play rule's season on it, and that is all: `director/genre.steer.ts` reads a row.
--
-- A steer set by hand wins outright while it is in force; seasons in force together add their genres.
-- Neither is ever a veto. Seeds nothing.
create table deadair.genre_seasons (
    id uuid primary key default gen_random_uuid(),
    -- Present for the reason it is on every other station-owned table.
    station_key text not null default 'main',
    -- What the operator calls it ("Christmas"). Only the console reads it.
    name text not null constraint genre_seasons_name_check check (length(btrim(name)) between 1 and 80),
    genres text[] not null constraint genre_seasons_genres_check check (cardinality(genres) between 1 and 20),
    -- Two `MM-DD` days, wrapping the year end when `season_from > season_to`, as a never-play rule's
    -- are. Required here: a season with no dates is a steer that never ends, which is not this.
    season_from text not null constraint genre_seasons_season_from_check check (season_from ~ '^\d{2}-\d{2}$'),
    season_to text not null constraint genre_seasons_season_to_check check (season_to ~ '^\d{2}-\d{2}$'),
    -- The schedule slots it leans. Empty means every show.
    slot_ids text[] not null default '{}',
    -- Off keeps the row for next year without it leaning anything.
    enabled boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index genre_seasons_station_idx on deadair.genre_seasons (station_key);

select deadair.add_updated_at_trigger('deadair.genre_seasons');

-- migrate:down

drop table if exists deadair.genre_seasons;
