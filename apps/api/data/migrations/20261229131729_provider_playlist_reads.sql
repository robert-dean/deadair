-- migrate:up

-- Which version of each provider playlist the library sync last read to the end, and the records it
-- found there, so the next walk can leave an unchanged playlist alone.
--
-- The scheduled walk used to read every page of every playlist every hour whether or not anything had
-- changed. For an account with some 10,000 playlist entries that is about 200 requests an hour and
-- 5,000 a day, nearly all of them for pages the station already had, and Spotify answered by refusing the
-- app altogether once its allowance was spent (#1128). A provider's playlist listing already says
-- whether each playlist changed (Spotify's `snapshot_id`), and this is where the last answer is kept.
--
-- One row per playlist, where `provider_playlist_listings` holds one per plugin, because these are
-- written one at a time as the walk goes: a walk cut short by a rate limit keeps what it did read,
-- and the next one starts from there rather than from the first playlist again.
--
-- The record ids are kept because the sweep needs them. It retires every copy a walk did not see, so
-- a playlist that was skipped has to be able to say what is in it.
create table deadair.provider_playlist_reads (
    -- Present for the reason it is on every other station-owned table.
    station_key text not null default 'main',
    -- Manifest id of the plugin. A soft reference, as everywhere.
    plugin_id text not null,
    -- The provider's own id for the playlist.
    playlist_id text not null,
    -- The provider's mark for this version of the playlist. Opaque: only ever compared for equality.
    revision text not null,
    -- The provider ids of the records that were bound from it, matching `track_sources.external_id`.
    external_ids text[] not null,
    -- When it was read. An old enough read is not trusted, so a record's own details still refresh.
    read_at timestamptz not null default now(),

    primary key (station_key, plugin_id, playlist_id)
);

-- migrate:down

drop table if exists deadair.provider_playlist_reads;
