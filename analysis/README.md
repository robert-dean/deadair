# The analysis sidecar

Measures one track's audio and answers with offsets: where the record actually starts, where it is
underway, where the ending begins, where it stops. The station reads those to trim dead air off the
head and tail of every record, to know how long it may talk over an intro, and later to size a blend
between two records.

It also **joins** several files into one, which is the same work seen from the other end: both need
decoded PCM, and decoding is the one thing that does not happen in Node. And it **transcodes** one
file into a small AAC copy for a listener to send on, for the same reason: encoding does not happen in
Node either.

**This directory is one implementation of the contract below, not the contract itself.** Anything
that answers these endpoints is a valid analyzer, and swapping to it is a `baseUrl` change in the
plugin's config. That is the whole reason the boundary is HTTP. `/join` and `/transcode` are optional
in that contract: a station whose sidecar answers 404 to either keeps every other thing an analyzer
does, and the plugin turns that 404 into an `unsupported` the station degrades over rather than a
fault.

App-side those are three CAPABILITIES (`analysis`, `mixer` and `transcode`, with their own keys)
while remaining one sidecar behind one plugin declaring all three. The split is about which plugin the host PICKS for
each job, not about which program does the work; `packages/plugin-sdk/src/capabilities/mixer.ts`
argues it.

## Why it is a separate program

One reason, and it is worth knowing which one, because an earlier draft of this section gave two.

**Decoding does not happen in Node.** Every field here comes from PCM samples rather than from a
container, and the API server is the one place the station's architecture says audio does not go. A
CPU-bound decode loop inside the request path would be a decision nobody made. If this container is
ever "simplified" back into app code, that is the thing being given up, and it will not be visible in
the diff.

**It is not here for licence reasons**, which is the half that was wrong. The second reason used to
be that a separate program speaking HTTP is a materially different position from linking a copyleft
toolkit into the API process. True, and irrelevant: nothing copyleft or non-commercial enters the
analysis path at all, weights included (the rule below), so the boundary never has to carry that
weight and must not be spent as if it could. Today's dependencies are a
decoder invoked as a binary and two permissively licensed array libraries; the beat layer's will be
permissive too, or it will not be pinned.

### The rule, stated once

**Nothing copyleft and nothing non-commercial enters this path — code, transitive dependencies, or
model WEIGHTS — and this process boundary is never spent as a workaround for one.**

The weights are the half a scanner misses, and they are the reason this is read by hand rather than
generated. A permissively licensed package can wrap non-commercial checkpoints and the metadata will
not say so: madmom is BSD and its checkpoints are CC BY-NC-SA, which is why it is not here. A package
can also declare nothing at all. So the licence that decides a pin is the one in the project's own
licence file, read before the line is added, or the line is not added.

Transitive entries count for the same reason. `beat_this` is MIT with MIT checkpoints and requires
`soxr`, which is LGPL, so it is installed `--no-deps` out of `requirements.nodeps.txt` with the one
resample it wanted soxr for done in scipy instead. `requirements.txt` carries the evidence per line,
which is the place to add to when something new is pinned.

`/transcode` asks ffmpeg for its NATIVE `aac` encoder, which is part of ffmpeg proper, and never for
`libfdk_aac`, which is non-free and so falls on the wrong side of this rule. Debian's ffmpeg is built
without it anyway; the point of saying so is that a "better" AAC encoder is the obvious thing to reach
for, and `test_transcode.py` pins the command so nobody does.

The four cue points and the vocal fields are outside the question entirely — band-limited energy
between 200 Hz and 4 kHz, no toolkit — which is why this only ever came up for the beat layer. So is
brightness, a Fourier transform in numpy and nothing else, and the loudness curve, an RMS in numpy.

## Measuring the beat tracker

`beats.check.py` runs `beat_this` over real records and reports each record's tempo, confidence and
the parts of that confidence, with the seconds and memory it cost. `--listen` renders a record with
clicks on its beats and downbeats. It exists because a detector has shipped here once on synthetic
evidence alone (discussion 45, "The vocal fields cannot be measured this way"), so every threshold a
consumer leans on is chosen from its output on this library. Its docstring has the command.

## The contract

### `GET /health`

Cheap. Does no work, decodes nothing.

```json
{ "status": "ok", "schemaVersion": 2, "analyzer": "deadair-analysis/0.4.0", "maxConcurrent": 4, "rssMb": 118.4 }
```

Two callers, two purposes. The plugin's connection test uses it so the console can say "not
reachable" before any track is queued. And it is where an operator sees a **schema mismatch**: an
analyzer answering a version the host does not know is a configuration error worth reporting, not a
reason to write rows nothing can read.

`maxConcurrent` is the decode ceiling — see `ANALYSIS_WORKERS` below. It is reported rather than
enforced on the caller: the station repeats it on the connection test so that asking for more than
this is visible, since the alternative is a walk that got no faster and nothing anywhere saying why.

`rssMb` is this process's resident memory right now, and it is the only field here that moves between
two calls. It is reported because a process that decodes whole records accumulates resident memory
the allocator does not return — independent of any leak — and the symptom of that is a container
killed hours later with nothing to attribute it to. Nothing acts on it; it exists so there is a
baseline to compare against when the measurements get more expensive. **Optional**, and omitted off
Linux rather than faked: `resource.getrusage` looks like the portable answer and reports the PEAK
rather than the current figure, in kilobytes on Linux and bytes on macOS.

### `POST /analyze`

```jsonc
// request
{
  "url": "https://…",     // complete and self-authenticating; this service fetches it
  "durationMs": 214000    // optional, the catalog's claim, used only as a truncation cross-check
}
```

```jsonc
// response, 200
{
  "schemaVersion": 2,
  "analyzer": "deadair-analysis/0.4.0",
  "complete": true,
  "durationMs": 213880,
  "data": {
    "cueIn": 180,
    "introEnd": 12400,
    "outroStart": 198200,
    "cueOut": 213600,

    "integratedLufs": -8.4,   // gated programme loudness, BS.1770
    "truePeakDb": 1.2,        // oversampled; legitimately above 0
    "samplePeakDb": -0.1,

    "tagGainDb": -9.6,        // what the FILE's own tags ask for
    "tagReferenceLufs": -18,  // and what that gain is relative to
    "tagPeakDb": -0.1,        // a SAMPLE peak, by ReplayGain's definition

    "bpm": 117.1,             // beats a minute, octave-ambiguous, stored as measured
    "beatConfidence": 0.994,  // 0 to 1, how far to trust that
    "downbeats": [460, 2510], // where each bar starts, absolute into the file

    "brightnessHz": 812.4,    // where the spectrum's weight sits: half of the record's energy

    "loudnessCurve": [-60, -31, -14, …] // 300 slices of the whole file, whole dBFS, -60 to 0
  }
}
```

Every offset in `data` is absolute, into the file, in integer milliseconds — `cueOut` included.
Storing it relative to `cueIn` is the obvious-looking choice and is wrong: everything downstream seeks
in file time, so a relative figure has to be re-based at every read and eventually one read is not.

The three loudness fields are **optional and omitted rather than floored**. A silent or near-silent
track has no loudness, and the alternative to leaving it out is a value like −80 that a caller would
then "correct" by fifty decibels. Absent means no opinion, which every consumer already handles.

The three `tag*` fields are **what the file claims, not what this service measured**, read off the
container's own ReplayGain or R128 tags in the same ffprobe that reports the channel count. Most
files carry none of them. `tagGainDb` is meaningless on its own, which is why `tagReferenceLufs` is
always reported beside it: a gain is a correction relative to some level, R128 fixes that level at
−23 LUFS and ReplayGain is assumed to mean −18, and the two are five decibels apart. Subtracting the
pair gives the loudness the tagger believed the record has. Album gain is deliberately not read — the
station plays records in an order nobody sequenced — and `tagPeakDb` is a sample peak, so nothing
should cap a boost with it when `truePeakDb` is right there.

`data` is stored by the host as an opaque blob under `schemaVersion`, with one exception:
`loudnessCurve` is lifted out into columns of its own and kept only beside the response's `durationMs`
(see below). That is what lets a later
version add a tempo, a downbeat grid or a vocal curve without touching the plugin, the host or the
database. Adding an OPTIONAL field does not bump that version: every consumer already has a defined
answer for one being absent, so a row written before the field existed is a correct row of this
version rather than a stale one. The `tag*` fields arrived exactly that way. A row measured before
them keeps its measured loudness, and re-measuring the catalog is how it picks them up.

**Version 2 is that re-measure, and the one bump that changed no shape.** The beat fields and
`brightnessHz` arrived as optional fields on version 1, so they reached new records and nothing else.
Raising the version is what makes the station's walk measure every existing record once more: last,
behind any new record, a day apart after a failed try, and with nothing a version-1 row carries going
unread meanwhile, because the station reads from version 1 (`ANALYSIS_READABLE_SINCE_VERSION`) and
only the walk asks for the current one. On a library of about 7,300 records the beat tracker makes it
about two weeks of background work; everything else in a measurement is seconds a record.

The three beat fields are **optional and arrive together or not at all**. They are absent for a record
with no pulse to report, for a tempo outside 40 to 220 BPM, for a record longer than
`ANALYSIS_BEATS_MAX_SECONDS` (900), and whenever the tracker failed, which never fails the measurement. The tracker runs one record at a time on `ANALYSIS_BEAT_THREADS` threads
(2) whatever the concurrency, because the mixer shares the machine in the single image. `ANALYSIS_BEATS=off`
leaves it out altogether, torch included, for a machine short of memory.

`brightnessHz` is **optional** on the same terms: absent for a record with under 20 seconds sounding,
and whenever its pass failed, which never fails the measurement. A row measured before it is a correct
row with no brightness, and the station ranks such a record's energy on its loudness alone until the
version-2 re-measure above reaches it. It is
measured whatever `ANALYSIS_BEATS` says and whatever the record's length, because it costs a fraction
of a second; see "How brightness is measured".

`loudnessCurve` is **optional** and costs no second read: the RMS of each of 300 equal slices of the
file, in whole dBFS from −60 (the floor the cue points call silence) to 0, read off the same folded
signal the cue points are measured from and in the same pass. Slice `i` starts at
`i × durationMs ÷ length`, so the response's own `durationMs` is its time base; a record shorter than
300 samples has one slice a sample, and an empty decode omits the field. It is for a console to draw a
record's level and its four cue points together, and nothing measures from it. A row measured before
it simply has none until the record is measured again, which is why it bumps no version.

What the station keeps of it, for anybody writing another analyzer: the curve is stored only with a
positive `durationMs` beside it, only as whole numbers (a fractional level drops the whole curve rather
than being rounded), and only between 1 and 2000 slices. A level outside −60 to 0 is clamped. The 300
here is this service's choice and not a rule. A curve that fails any of that is dropped and the cue
points beside it are kept, since nothing on air reads the curve.

Synchronous, deliberately. The caller is a background walk with its own time budget and its own
concurrency setting, so nothing is waiting on the response and a job-id-plus-polling protocol would
buy state in this service for no gain. Expect a request to take on the order of seconds per track.

#### One fetch per track, and it is deliberate

The audio is downloaded once, to a temp file, and ffprobe and ffmpeg then read that file locally.
The obvious alternative — hand the URL to both and let them stream it — was what shipped first, and
it cost **eight HTTP requests for one nine-megabyte track**, measured against the real track fetcher.
A container format wants its header and its trailer, so each tool opens and seeks, and every one of
those requests crosses the provider's rate limits on the same credential the station plays on.

That also makes `complete` answerable directly: bytes received against `Content-Length` catches a cut
transfer exactly, where a duration comparison only catches one big enough to shorten the decode. Both
checks are applied, because neither subsumes the other — a preview clip arrives complete and is still
not the track.

#### What it will fetch

Only `http` and `https`, on the url it is sent and on every redirect. urllib on its own also opens
`file:`, so without that a url was a read of anything on this container's disk.

The url it is sent is fetched wherever it points, private addresses included, because it is always
one of the station's own (`/playout/audio/{id}`, the segments `/join` stitches) and those live on the
station's private address by design. A redirect is an address picked by whatever answered, so each
hop is resolved and refused as `unfetchable` if it reaches this machine or its network. A hop back to
the origin that was asked for is followed, and so is one to an origin in `ANALYSIS_ALLOWED_ORIGINS`.
None of this replaces listening on loopback only: anyone who can reach the port still chooses the
first address.

#### `complete` is load-bearing and only this service can answer it

The host hands over a URL and never sees the bytes, so it cannot tell a whole download from a
truncated one. A capped or interrupted fetch produces perfectly confident measurements of a file that
was never the track, and the specific lie it tells is that a record which fades ended cold — which is
exactly the case the measurement exists to serve.

So this service reports it, and the host filters on it. An implementation that always answers `true`
has silently disabled the check. A genuinely short track is `true`; a download that stopped early is
`false`, told apart using `durationMs` where the caller supplied one.

### `POST /join`

```jsonc
// request
{
  "parts": [                 // in the order they are to be heard
    { "url": "https://…" },  // each complete and self-authenticating, as /analyze's is
    { "url": "https://…", "gainDb": -4.5 }  // optional: turn this part up or down after its trim
  ],
  "gapMs": 200,              // silence BETWEEN the parts. 0..2000, default 200
  "trim": true               // take each part's own leading and trailing silence off first
}
```

```
// response, 200
Content-Type: audio/flac
X-Duration-Ms: 184320

<the audio>
```

The one endpoint here that answers audio rather than JSON. Errors take the same shape as
`/analyze`'s, so a caller has one failure vocabulary for the whole service.

#### What it is for

A production — a phone-in, a podcast, a long bulletin — is written one beat at a time, because a beat
is one model call in one voice. It used to AIR that way too: seven turns of a three-minute call were
seven items in the station's running order, seven hand-overs to the player, and the pause between one
turn and the next was the speech engine's own padding plus whatever the transport added. Nothing
could tune it, because there was nothing between the beats to tune. Joining them makes that pause a
number.

#### Why `trim` is on by default

A gap inserted between two files that each carry a few hundred milliseconds of engine padding is not
a gap of `gapMs`; it is `gapMs` plus two unknowns that move with the voice and with the line. So each
part is trimmed to its own `cueIn..cueOut` first, with the same −60 dBFS floor described under the
four points — chosen to sit below a quiet transfer's noise floor precisely so a trim does not clip an
attack. A part that measures as silence all the way through is kept whole rather than trimmed to
nothing: a beat of room tone is still a beat somebody wrote.

The silence goes **between** the parts and never at the ends, which is the same rule read twice: what
comes back is one item in a running order, and padding its head would put back exactly the dead air
the trim just removed.

#### FLAC, and the ceiling behind it

The answer is FLAC because it is lossless — no turn is taken through a lossy step on its way into the
programme — and because it is about half the size of the equivalent wav. That is not tidiness: the
station caps a plugin's response body at 64 MB, which 48 kHz wav reaches on a feature-length
production.

Every part is decoded at the same channel count, the widest any of them claims, so a mono turn beside
a stereo one is widened rather than the stereo one folded. A join longer than `ANALYSIS_MAX_SECONDS`
is refused rather than cut: answering with the first half of a programme would air as one. So is one
of more than 64 parts, which is a mistake upstream rather than a long programme.

`/join` runs under the same concurrency ceiling as `/analyze`, because it is the same work. It
decodes every part it is given, and a join that escaped the ceiling would be a way past the operator's
own concurrency setting into the machine's memory.

### `POST /transcode`

```jsonc
// request
{
  "url": "https://…",   // complete and self-authenticating, as /analyze's is
  "bitrateKbps": 64,    // 16..320, default 64
  "channels": 1         // 1 or 2, default 1
}
```

```
// response, 200
Content-Type: audio/mp4
X-Duration-Ms: 60000

<the audio: AAC in an .m4a, index at the front>
```

A small copy of one file, made to be SENT rather than aired: the station asks for it when a listener
shares a talk break, and a minute of speech at the defaults is about half a megabyte, which fits a
plain MMS where the rendered wav (three megabytes a minute) does not. Lossy, and that is fine for the
reason it is not fine for `/join`: nothing this answers ever goes back into the programme. The
station decides the numbers; they are parameters here only so that decision lives in one place.

It writes to a temporary file rather than a pipe, because an ordinary MP4's index is written last and
needs a seekable output, and `+faststart` then moves the index to the front so a phone can start
playing before the last byte arrives. Both that file and the download are gone before the answer is
sent, failures included. A download that arrived short is refused as `unfetchable` rather than
encoded: a short copy sent to somebody is wrong with nobody downstream to notice.

Under the same concurrency ceiling as the other two, because it decodes a whole file.

### Errors

`4xx` / `5xx` with:

```json
{ "error": { "code": "undecodable", "message": "…" } }
```

| Code | Means |
| --- | --- |
| `unfetchable` | the URL did not serve anything |
| `undecodable` | it served something, and it was not audio this decoder knows |
| `truncated` | the audio stopped early enough that measuring it would lie |
| `internal` | anything else |

The adapter plugin maps these onto `PluginError`, and the station records the failure against the
track so an undecodable file is not re-fetched and re-decoded on every pass forever.

## How the four points are found

`cueIn` and `cueOut` are the cheap two: the first and last frame whose RMS crosses a floor around
−60 dBFS. That is the whole algorithm, and it is most of the audible benefit.

`introEnd` and `outroStart` are the real work. The envelope they are measured from is band-limited to
roughly 200 Hz–4 kHz on purpose, and this is the one detail worth not losing:

> **A detector weighted to low frequencies places `outroStart` too early on a quiet ending.**

That is the exact case an ending-aware transition exists to serve, so a full-band envelope fails
hardest where it matters most. The band above keeps the decision on the part of the spectrum where
voices and lead instruments live, which is what a listener is actually tracking when they hear a
record "still going".

From that envelope: a reference level is taken as a high percentile inside the sounding region,
`introEnd` is where the smoothed envelope first sustains a useful fraction of it, and `outroStart` is
the last moment it was still there. A record that ends cold has its last full moment near the end and
so a short outro; one that fades has it early and a long one. No constant to tune per record, and no
classifier.

## How loudness is measured

To ITU-R BS.1770-4 / EBU R128: K-weighting, 400 ms blocks at 75 % overlap, an absolute gate at
−70 LUFS and a relative gate 10 LU below the ungated mean. `truePeakDb` is 4× oversampled, because
the reconstructed waveform between two samples routinely exceeds both of them by around a decibel —
which is exactly the margin a boost has to respect, and the reason sample peak alone is not enough.

The decode happens at **48 kHz** because that is the rate BS.1770 publishes its filter coefficients
at. Nothing else here needs it, but re-deriving those coefficients for a lower rate is the step most
likely to be quietly wrong, and decoding twice would cost more than the extra samples do.

**The channels are kept, and that is not a nicety.** BS.1770 SUMS the weighted power of each
channel; a stereo→mono downmix averages them. Measuring the downmix shipped once and was wrong in two
ways at once, both confirmed against ffmpeg: uncorrelated material read 3.0 dB low (−18.8 against a
true −15.8), and anti-phase material cancelled to nothing and produced no reading at all. Real music
sits between the two, so the error was material-dependent and unpredictable, which is worse than a
constant one. The cue points still want a single signal, so the fold happens for them alone and is
energy-preserving (`sqrt(mean(x²))`) rather than an average, so anti-phase content survives it.

Anything wider than stereo is folded to stereo rather than measured with the surround weights the
standard defines. A music catalog is stereo, the fold is what a listener on this mount hears anyway,
and implementing weights against material nobody here can test would be worse than saying so.

Three facts worth keeping, because all of them look like bugs when you meet them:

- **The calibration frequency is 997 Hz, not 1000.** The K-weighting curve's gain at 997 Hz is
  +0.691 dB, which cancels the −0.691 offset in the loudness equation exactly — so at that one
  frequency, LUFS is simply RMS in dBFS. At 1000 Hz the curve is already +0.698 dB, so a test written
  there reads 0.7 LU high and looks like a broken implementation.
- **A true peak above 0 dBTP is real, not a clamping failure.** It means the master overshoots on
  playback, which is the thing worth knowing before adding gain to it.
- **True peak is measured in chunks, and only each chunk's middle counts.** The resampler zero-pads
  what it is handed, so every chunk ends in a step that rings, and the ringing overshoots by up to a
  decibel — a whole decibel of headroom the station would then decline to use. The context either
  side is only worth having because the output is trimmed back to it; without the trim, the overlap
  just moves the artifact.

Both numbers agree with ffmpeg's own independent `ebur128` filter to two decimal places on mono,
correlated stereo, uncorrelated stereo and anti-phase signals. That is the cheapest available
cross-check and it is worth repeating after any change here, because every failure this code has had
so far produced a number that looked entirely plausible:

```bash
ffmpeg -nostdin -hide_banner -i track.mp3 -filter_complex ebur128=peak=true -f null -
```

## How brightness is measured

`brightness.py`. The spectral centroid of each 46 ms frame (where the weight of the spectrum sits,
`sum(f * power) / sum(power)`), and the median of that over every frame above the cue points' −60 dBFS
floor. A 200 Hz tone reads 200; white noise reads a quarter of the sample rate; real records ran from
about 130 Hz (dark, bass-led club music) to 1,500 Hz (bright, cymbal-heavy rock) on the library it was
chosen against. The median, so one crash or one breakdown moves it as little as a frame should. It is
**invariant to gain**, which is the point of it: it is the half of a record's energy that turning the
record up must not move.

It reads the channels **averaged** at 22.05 kHz, the signal the beat tracker already reads, made once
for both. **Never `loudness.to_mono`**, which rectifies; `loudness.py` says what that did to a bassline. Frame by frame in
passes, so a thirty-minute record never holds its whole spectrogram: that would be about 320 MB, the
largest allocation in a measurement. Measured with the passes on and off, a measurement's peak did not
move (356 against 354 MB on a 3.7 minute record, 605 against 610 MB on 7.9), because the decode and
the loudness passes set it and are let go of first. The averaged signal is made even with
`ANALYSIS_BEATS=off` for that reason: it is about half a second, and memory the peak already covers.

### Why brightness, and why it is half of an energy

The station's ENERGY is a record's loudness (`integratedLufs`, already measured) and its brightness,
each ranked against the station's own library and averaged; the sidecar answers only the two absolute
figures, because it cannot know the library. The pair was chosen on 40 records drawn at random from a
real library (2026-11-20), against felt-energy scores of 1 to 5 written down **before** any figure was
computed. Those scores are one listener's, so the table says which features agree with an ear, not how
accurate any of them is. Spearman's ρ, and the cost per record in a two-CPU container:

| Candidate | ρ | Cost |
| --- | --- | --- |
| Integrated loudness | 0.63 | already measured |
| Median short-term loudness | 0.62 | small, and no better |
| **Brightness** | **0.70** | **0.23 s** after a resample the beat pass already does |
| Onset rate (spectral-flux peaks a second) | 0.46 | about 1 s |
| Percussive share (median-filter separation) | 0.37 | 7.8 s |
| Loudness range | −0.39 | small |
| **Loudness and brightness, ranks averaged** | **0.77** | |
| ... and percussive share | 0.77 | +7.8 s for nothing |

Two biases come with it, and the station answers both by ranking a show's records against the other
records it is choosing between rather than against the whole library: **brightness reads dark club
music as calm** (the bottom third of that sample was mostly melodic techno and house), and **loudness
carries the mastering era** (a seventies master is quieter than any modern one, felt or not).

Not a model, because two cheap, explainable measurements already give this, and a model would bring
weights into the licence rule above. Not onset density, the obvious candidate: it agreed at only 0.46, well
below brightness, and the vocal detector discussion 45 records is the evidence of how rhythmic
popular music defeats features read off an envelope's movement.

`energy.check.py` repeats the measurement on any records it is given, with an optional file of felt
scores, so the composition is judged by ear on real music before anything leans on it. Its docstring
has the command.

## Configuration

| Env | Default | What |
| --- | --- | --- |
| `ANALYSIS_WORKERS` | `min(4, cores)` | the MOST that may decode at once |
| `ANALYSIS_PORT` | `9321` | listen port |
| `ANALYSIS_MAX_SECONDS` | `1800` | refuse audio longer than this |
| `ANALYSIS_MAX_BYTES` | `512M` | refuse a download larger than this |
| `ANALYSIS_FETCH_TIMEOUT_S` | `180` | how long to wait on the audio fetch |
| `ANALYSIS_ALLOWED_ORIGINS` | empty | origins a redirect may reach although they are private (`http://host:port`, comma-separated) |

`ANALYSIS_WORKERS` is a **ceiling, not an operating value**. How many tracks actually decode at once
is the station's own `analysis.concurrency`, because the walk is the station's and it is the number an
operator can change from a console; this is the most of this machine the walk may ever have.

The split is what lets one knob do the job. The station still cannot compute this — an operator may
point `baseUrl` at a machine with thirty-two cores or at a Raspberry Pi — so the machine keeps a veto,
but a veto expressed as a ceiling costs nothing until it is reached. Expressed as the operating value,
which is what this was, it silently discarded every increase the console made and looked exactly like
a setting that does not work.

The default is `min(4, cores)`, and the bound is memory rather than CPU: a decode holds the whole
record as float32 at 48 kHz, ~110 MB for five minutes of stereo, and the folded copy the cue points read
adds half that again. The loudness curve reads that folded copy a slice at a time (about 1.2 MB of
float64 on a sixteen-minute record) and `_analyze` lets the copy go straight after it, before the
spectral passes: computing the curve anywhere later would hold the fold under the beat model. Everything else works a pass at a time on top of those two, so one record peaks at
about 350 MB resident on five minutes, 730 MB on sixteen and 1.2 GB at the thirty-minute
`ANALYSIS_MAX_SECONDS` limit, 116 MB of which is the idle process. Length is what sets it, and workers
add up. Set it lower to lend the walk less of a machine that is also
running the station. Requests above it wait here, and they spend their own timeout waiting, so a
ceiling well below `analysis.concurrency` costs measurements rather than merely slowing them.

## Running it

```bash
docker compose up -d analysis
```

Then, without involving the app at all:

```bash
curl -s localhost:9321/health
```

```bash
curl -s -X POST localhost:9321/analyze -H 'content-type: application/json' -d '{"url":"http://localhost:8000/some.mp3"}'
```

```bash
curl -s -X POST localhost:9321/join -H 'content-type: application/json' \
  -d '{"parts":[{"url":"http://localhost:8000/one.wav"},{"url":"http://localhost:8000/two.wav"}],"gapMs":200}' \
  -o joined.flac
```

```bash
curl -s -X POST localhost:9321/transcode -H 'content-type: application/json' \
  -d '{"url":"http://localhost:8000/break.wav"}' -o break.m4a
```

Check the answers against the file in an audio editor by eye once. There is no test that can hear it,
and that goes double for the gap: 200 ms is a starting point somebody has to listen to.

**The URL has to be reachable from this container**, which is not the same network position as the
API process. The bundled track fetcher is `liquidsoap:3679` inside compose and `127.0.0.1:3679` from
a host-run `pnpm dev`. A URL that works in the app and 404s here is the first thing to check when
every analysis fails at once.
