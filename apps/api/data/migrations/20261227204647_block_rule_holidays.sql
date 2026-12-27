-- migrate:up

-- A never-play rule can refuse a HOLIDAY's records as well as a genre, a tag or a version: `holiday`
-- with the value `christmas` refuses a Christmas record whether or not anybody tagged it one.
--
-- A fourth field rather than a looser genre rule, because a genre rule reads tags and nothing else, and
-- that is what it promises. On the live station, 2026-12-27, the first day a rule against the genre
-- `christmas` took over from the season, "Merry Blah Blah Blah" aired tagged heavy metal and "Santa
-- Claws Is Coming To Town" aired tagged nothing. Twenty Christmas records in 7793 were untagged, and
-- their titles, albums and stored lyric subjects said so in every case. `director/holiday.match.ts` is
-- the reader. The value is checked here as well as in the API, because a holiday this station cannot
-- recognise would be a rule that silently refuses nothing.
alter table deadair.block_rules drop constraint block_rules_field_check;
alter table deadair.block_rules add constraint block_rules_field_check check (field in ('genre', 'tag', 'version', 'holiday'));
alter table deadair.block_rules add constraint block_rules_holiday_check check (field <> 'holiday' or value = 'christmas');

-- migrate:down

delete from deadair.block_rules where field = 'holiday';
alter table deadair.block_rules drop constraint block_rules_holiday_check;
alter table deadair.block_rules drop constraint block_rules_field_check;
alter table deadair.block_rules add constraint block_rules_field_check check (field in ('genre', 'tag', 'version'));
