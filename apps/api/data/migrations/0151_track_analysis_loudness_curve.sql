-- migrate:up

-- A record's level over time, for the console to draw with its four cue points on top: where it is
-- quiet, where it fades, and so why a blend landed where it did.
--
-- `loudness_curve` is the analyzer's `loudnessCurve`: a fixed few hundred slices of the whole file, each
-- a whole dBFS figure from -60 to 0. `loudness_curve_span_ms` is the decoded duration those slices
-- divide evenly, which is what places a cue point (absolute file time) over the right bar. Both or
-- neither, since a curve without its span cannot be lined up with anything.
--
-- Columns of their own rather than a key in `data`, which the analyzer would otherwise have put it in:
-- the director, the crossfade and the running order read `data` whole for every record they look at,
-- and none of them has any use for three hundred integers each time. Only the one console read wants
-- them, and it selects these and nothing else.
--
-- Null on every row measured before the analyzer reported it, and that is a complete answer: the
-- console shows no curve. Re-measuring the record (clearing its analysis) fills it in; nothing here
-- re-measures the library.
alter table deadair.track_analysis
    add column loudness_curve smallint[],
    add column loudness_curve_span_ms integer constraint track_analysis_loudness_curve_span_check check (loudness_curve_span_ms > 0),
    add constraint track_analysis_loudness_curve_pair_check check ((loudness_curve is null) = (loudness_curve_span_ms is null));

-- migrate:down

alter table deadair.track_analysis
    drop constraint track_analysis_loudness_curve_pair_check,
    drop column loudness_curve_span_ms,
    drop column loudness_curve;
