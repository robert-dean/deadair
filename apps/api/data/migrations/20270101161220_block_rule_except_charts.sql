-- migrate:up

-- A never-play rule can leave chart shows alone.
--
-- A rule is absolute, and a chart is a document somebody else wrote: refusing part of it does not play
-- something better in its place, it shortens the show. On the live station, 2027-01-01, a rule against
-- the genre `christmas` came back into force on 12-27 while the chart was still the holiday one. It
-- took most of the top fifty and the whole top eighteen out of a countdown, which ended on number 19
-- two hours early, and a setlist cannot top itself up, so the station went silent until the next show.
--
-- Off by default, so every rule already written still refuses what it did.
alter table deadair.block_rules add column except_charts boolean not null default false;

-- migrate:down

alter table deadair.block_rules drop column except_charts;
