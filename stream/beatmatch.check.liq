# Renders one blend between two click records, so how closely two beat grids can be lined up in the
# pinned image, with no stretch, can be measured. Run it with stream/beatmatch.check.py; see
# stream/README.md.
#
# This is the evidence behind the beat-aligned rung in
# [crossfades](https://github.com/robert-dean/deadair/discussions/11), and behind it NOT being the
# beat-MATCHED rung that discussion designed. That one nudges one record's tempo through the overlap
# with a time-stretch that keeps the pitch. On 2.4.5 it cannot be built inside a transition:
#
#   `soundtouch` (and `ffmpeg.filter.atempo` / `rubberband`, which change the rate the same way) runs
#   on a clock of its own, because it reads its input at a different rate than it plays it. The
#   sources `cross` hands a transition belong to the output's clock, so wrapping either one fails at
#   the boundary with "Clock unification error", and the output stops. Measured 2026-12-17 on both
#   the outgoing tail and the incoming record.
#
# Stretching for real would mean moving the request queue onto a clock of its own behind a buffer,
# which restructures the audio clock and the HLS output. So the app lines the grids up instead: it
# stamps cue points that start the blend on a downbeat of each record, and keeps the tempos close
# enough that they cannot drift apart audibly before the blend ends.
#
# The overlap is the plain equal-power fade from radio.liq, copied, so what is measured is where the
# incoming record lands and nothing else.

settings.init.allow_root := true
settings.log.level := 3

playout_cross_out_key = "liq_cross_end_duration"
playout_cross_in_key = "liq_cross_start_duration"
playout_cross_hard_join = 0.1

def playout_cross_duration(m) =
  string.to_float(default=playout_cross_hard_join, string.trim(m[playout_cross_out_key]))
end

def transition(a, b) =
  blend = playout_cross_duration(a.metadata)
  if
    blend <= playout_cross_hard_join
  then
    sequence([a.source, b.source])
  else
    add(
      normalize=false,
      [
        fade.in(type="log", curve=6.4, duration=blend, b.source),
        fade.out(type="log", curve=6.4, duration=blend, a.source)
      ]
    )
  end
end

records_dir = environment.get("BEATMATCH_DIR", default="/w")

def click_record(name, blend_out, blend_in) =
  metadata.map(
    insert_missing=true,
    update=false,
    (fun (_) -> [(playout_cross_out_key, blend_out), (playout_cross_in_key, blend_in), ("deadair_item", name)]),
    once(single(path.concat(records_dir, "#{name}.wav")))
  )
end

blend = environment.get("BEATMATCH_BLEND", default="8.0")

# Files, not `add` over `sine`: `add` drops the end-of-track mark, so `cross` would see no boundary.
tracks = sequence([click_record("a", blend, "0.1"), click_record("b", "0.1", blend)])

crossed =
  cross(
    duration=playout_cross_hard_join,
    override_end_duration=playout_cross_out_key,
    override_start_duration=playout_cross_in_key,
    persist_override=true,
    transition,
    tracks
  )

output.file(%wav, fallible=true, on_stop=shutdown, environment.get("BEATMATCH_OUT", default="/tmp/beatmatch.wav"), crossed)
