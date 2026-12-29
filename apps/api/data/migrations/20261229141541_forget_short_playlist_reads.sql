-- migrate:up

-- Forget the playlist reads that may have stopped early, so those playlists are read again.
--
-- The library sync took any page under fifty records for the last one, and a plugin leaves out rows the
-- station cannot use (a removed track, a local file), so one of those on a full page ended the read
-- there. `provider_playlist_reads` then recorded the short read as the whole playlist, and an unchanged
-- playlist is not read again until that row is a week old. The sync now reads to the end, but only of
-- the playlists it reads.
--
-- Not every row, because reading everything at once is what spent the Spotify allowance in the first
-- place (#1128). A read holding as many records as the provider counts in the playlist is complete.
-- One holding fewer was cut short, or has local files or repeats in it, and costs one more read. One
-- whose count is not known is forgotten too.
delete from deadair.provider_playlist_reads r
where not exists (
    select 1
    from deadair.provider_playlist_listings l
    cross join lateral jsonb_array_elements(l.playlists) p
    where l.station_key = r.station_key
      and l.plugin_id = r.plugin_id
      and p ->> 'id' = r.playlist_id
      and (p ->> 'trackCount')::numeric <= cardinality(r.external_ids)
);

-- migrate:down

-- Nothing to put back: a forgotten read is written again by the next library sync.
