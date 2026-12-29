# Internals: speech, segments and pads

Words to audio: the speech plugins and their voices, the performance cues, the soundboard, the two
doors into each audio library, and how a segment moves through its stages.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## Speech, voices and cues

**The station's voice is a plugin, and there are four of them now.** `speech` capability, `plugins/kokoro`,
`plugins/chatterbox`, `plugins/rhapsode` and `plugins/elevenlabs`. A voice is an opaque station-level id (`host`, `newsreader`, or a persona's own key)
that the PLUGIN maps in its own config; the host never interprets it, and engine-specific knobs stay with the
engine. That map is a `list` config field with a station name, an ENGINE voice and an optional speed — it was
a single-line box of `host = af_heart` entries, which is why this station had 68 voicepacks installed and a
map holding the empty string, and why the engine cell is an autocomplete over what the server actually reports
(`suggestConfigOptions`) rather than free text with a good placeholder. It stays free text underneath, because
a Kokoro blend expression names no single voicepack and a Chatterbox clip may have been dropped in since the
last refresh.

**The two single-engine plugins SHIP a map** (`DEFAULT_VOICE_ROWS`), covering the same twenty slots against their own engines,
applied whenever the config maps NOTHING — an absent key, `"[]"`, blank and unparseable are one state, and
`shippedUnlessMapped` in each manifest is the single place that decides it. It read `config[VOICES_FIELD] ??
DEFAULT_VOICES_JSON` for as long as it existed, on the argument that this was the opposite call to
the station's break phrasings: clearing those produces a silent DJ and clearing this one produces a station
that speaks in one voice, which an operator may legitimately want. That distinction is not one the console can
express. The settings form submits EVERY declared field on every save (`config.fields.values.ts`,
`rowsForSubmission`), so a `list` nobody has touched is stored as `"[]"` the moment an operator edits the
server URL beside it — which made never-having-opened-the-form the only way to keep the shipped rows, and an
ordinary save the way to lose them in silence. This station lost them exactly that way and the logs are the
record: a `deadair.chatterbox` row holding `"voices":"[]"`, nineteen characters collapsed onto a
`defaultVoice` of `Axel`, and that a bare name where the clips are filenames, so the server answered 404 and
every break went to the floor. The half that is genuinely gone is the ability to ask for one voice by emptying
the table; the way to ask for it now is to map the voices onto one engine voice, which is a table an operator
can see rather than an empty box that means something. `render.speechPluginId` picks the speaker when several
can talk and takes the first in id order when nobody has, saying which — see plugin selection in
`apps/api/CLAUDE.md`.

**`plugins/kokoro` is the OpenAI-compatible plugin, and `/audio/voices` is not part of that.** It is Kokoro's own
addition, and neither OpenAI nor Ollama has it. `testConnection` is also what lifts a quarantine, so a 404 there
read as a dead server would have kept a plugin that speaks perfectly well quarantined until a reinit. On a 404 it
asks `/models` instead, reporting a model it cannot find rather than failing on it, since a server may take a name
it does not list. Ollama lists voices per model on its native `/api/show`, beside `/v1` rather than under it, and
that is where the voice suggestions come from there. A 400, 404 or 422 from `/audio/speech` puts the server's own
sentence in the error, because Ollama answers 400 to every format but `wav` and `pcm` and "for voice" would
otherwise blame the voice. Run against Ollama 0.40.14 on an Apple Silicon Mac, the only platform its announcement
named for speech then. Its WAV holds maximum sizes in the header because it streams; `ffprobe` and Liquidsoap 2.4.5
both measured and played that correctly, though a full break on a running station was not tried. The same version's
Linux container (ARM) refuses the model at the pull, with `this model requires MLX support`.

**`plugins/rhapsode` ships NO map, because it could not write one.** Its server holds several engines at once
and addresses a voice as the pair `(engine, voice)` — the server's own protocol says cross-engine namespacing
is the client's job and that the client keeps the table of pairs, which is what that plugin's `voices` field
is. A shipped row would have to name an engine, and which engines an operator installed is not knowable from
here; `af_heart` against an engine that is not there is `unknown_engine` on every break rather than a wrong
voice. So the engine column falls back to a `defaultEngine` setting, blank rows take it, and a station running
one engine fills that column in once. The consequence the other two plugins' argument warns about is real and
accepted: a fresh install with no rows reads everything in one voice until the operator maps them.

**It ASKS what the engine can do rather than claiming.** `GET /engines/{engine}/capabilities` is a document
per engine describing every build it can load, and `listCues`, `listDeliveries` and `listLimits` are that
document's answers — the first speech plugin to implement any of the three. Four rules make it safe.
Cues and deliveries are the UNION over every build the voices table can reach, which would be the wrong
default anywhere else and is right here because the SERVER strips what the build it is about to use does not
claim, per request: over-claiming costs a flourish rather than getting the word "laugh" read out. The
character ceiling is the MINIMUM, because the host asks once for the whole plugin and chunks everything it
says against one number. The effective build is the one the request names, then whatever is loaded, then the
engine's first — never `current`, which is absent entirely on a cold worker. And a document that will not
fetch leaves the last one standing rather than answering nothing, on this file's own rule that an engine which
could not be asked costs a plainer break and not the break.

**The same document decides the FORMAT, and that was measured rather than designed.** `mp3`, `opus` and
`flac` each need an ffmpeg with the matching encoder compiled in, and a rhapsode without one refuses the
request — `this worker cannot produce "mp3": ffmpeg is not on PATH`, 422, which is every break lost over a
setting nobody would think to change. The document's top-level `formats` says what it can actually encode
here and now, so the plugin falls back through `wav`, `flac`, `opus`, `mp3` to something on that list and logs
the substitution. `pcm` is never asked for at any point: it answers `audio/L16` with the rate in the
content-type parameters and `SEGMENT_CONTENT_TYPES` has nowhere to put it. The mime is read off the RESPONSE
rather than assumed from the request, since the server copies its worker's content type through verbatim, with
one rewrite — `audio/opus` is Ogg-encapsulated and the store files it as `ogg`.

**There is no model lifecycle in it, deliberately.** The server owns residency: it queues, evicts and reloads,
and `GET /residency` says what it is holding. The plugin's whole say is an optional `keepAliveSeconds` on each
request (`-1` never expires, `0` frees on release, blank leaves the server's own setting alone), which is the
same knob `unloadAfterRender` and `unloadAfterIdleMinutes` buy at the cost of a lifecycle, a poll loop and an
idle timer. A `speed` in the voices table is sent only where the effective build declares a `speed` dial and is
clamped to the range it declares, because an unknown dial key on that server is a 400 naming it rather than a
field quietly ignored.

**An engine that does not lazily reload is a plugin that must load it back, and the unload rides the stream's own end.** `plugins/chatterbox` is the case: after `/api/unload`, synthesis 503s until `/restart_server` is called (which hot-swaps the engine rather than killing the process, despite the name), so `ensureLoaded` runs before EVERY synthesis rather than once at startup — the previous render's unload may have emptied the server and nothing else will notice. Three things about it are load-bearing. A load that fails **unloads before retrying once**, because a CUDA OOM strands its own partial allocations (3.5 GiB measured on a 16 GiB card) and an immediate retry throws itself at a GPU it just filled. It fails as **`unavailable` rather than `upstream`**, which is what makes a cold start that ran out of budget keep the segment's words on the row instead of writing the break off. And the unload fires from the **audio stream's end** rather than from `speak`, which returns long before the audio does — all three endings count once (drained, cancelled, refused as implausible), and `SpeechGate` serializing the engine is why this needs no in-flight counter the way the previous station's renderer did. `unloadAfterRender` is **off** by default: an unload reclaims roughly 70% of what the model held, because the graphics runtime keeps the rest until the server exits, so it buys a few gigabytes at the price of a load before the next break and is worth it only on a genuinely contended card. The same argument applies to the OTHER model on that card and `plugins/llm` has no equivalent; see [station-intelligence](https://github.com/robert-dean/deadair/discussions/37).

**The same plugin also lets the model go on its own once the station stops airing, and never while it airs.** `unloadAfterIdleMinutes` (default 15, `0` = never) is a countdown that runs only while `host.air` says the station is off: it starts when a synthesis ends off air, or when the station stands down with this instance holding a model it loaded, and it clears the moment the next `speak` starts or the station comes back on. On air the model is kept however long the station goes between breaks. That is the whole change from what this used to be, a timer since the last synthesis: a guess at "the station stood down" from the one thing the plugin could see, and wrong exactly when a quiet spell of several records outlasted the window, so the break after it paid for a cold start mid-programme. Off air means `PlayoutPusher.wantsAir` is false (no programme, or the audience gate shut after its linger), carried to plugins as `air.wanted` on the station bus ([#452](https://github.com/robert-dean/deadair/discussions/452)). The countdown never drops a model this instance did not load, which is the disposer's own rule, so a station that boots with nobody listening leaves whatever the server preloaded alone. **Coming on air loads the model ahead of the first break**, so that break (usually the welcome, written and spoken at once) does not wait out the load. It shares one load in flight with `speak`, because a second `/restart_server` hot-swaps the engine under the first; it is skipped while `unloadAfterRender` is on, whose whole point is a card free between breaks; and it happens on the edge only and never in `onLoad`, which runs inside the host's `init` call and would be cut off by its deadline. A warm-up that fails is logged and the first break tries again, as `unavailable`. The cost is the arrival that leaves at once: the model is loaded for the audience linger plus the countdown, about twenty minutes, for nobody.

**`plugins/elevenlabs` is the one engine on somebody else's computer, and it ships no map for rhapsode's reason
one step further.** A row names an ElevenLabs `voice_id`, and which voices an account holds is the account's
business: a shipped id the account lacks is `voice_not_found` on every break. So unmapped voices read in
`defaultVoice`, and the voice column autocompletes from the account's `/v1/voices`. Four things are load-bearing.

**No shipped default is on every account, so Test connection asks.** The default was George until ElevenLabs
retired its Default voices on 2026-12-31, which accounts made since March 2026 never had. It is now Eldrin, a
Voice Library voice ElevenLabs says will stay. The account's `/v1/voices` cannot say whether a library voice
works: a paid plan speaks one it never saved, and a free plan may not use one it did. So a configured voice that
is missing from the list, or is listed as `professional`, is asked to say one word, a few billed characters, two
at a time inside one 2.5 second budget. A refused voice is named and one there was no time for is counted. A spent
quota is not a refusal of the voice. The test fails only when every configured voice is refused, because the
breaker's recovery probe is the same call and one retired voice must not keep the others quarantined. A plan that
does not cover a voice answers 402, filed `forbidden` on the quota's argument below.

**What a model can do is a TABLE, not a request** (`elevenlabs.models.ts`). `GET /v1/models` reports languages
and a ceiling and says nothing about the two things that break a line: which `voice_settings` a model reads
(Eleven v4, the default, reads stability and similarity only, and its docs say so) and which audio tags it
performs. A row's `style` and `speed` are sent only where the table lists them, on rhapsode's dial rule, and
cues are claimed only where ElevenLabs LISTS a tag for that model: on v4 `[laughs]`, `[sighs]`, `[gasps]` and
`[clears throat]`, with `hushed` and `frantic` as a leading `[hushed]` or `[rushed]`. Chuckle, cough, sniff and
groan have no listed tag and are not claimed, because a guessed spelling read aloud is the one failure
`listCues` can cause. A model the table does not know is still spoken by and credited with nothing. The
languages are the exception and ARE asked, once, because v4 lists ninety. `language_code` goes only to Flash
v2.5, the one model documented to enforce one; the API refuses a code a model does not take, and a refused line
is a lost break.

**An empty quota is `forbidden`, not `upstream` and not `auth`.** ElevenLabs answers both a bad key and a spent
month with a 401, so `elevenlabs.errors.ts` reads the reason in the body (`detail.status`, or `detail.code` as
the current docs have it) rather than the HTTP status. `upstream` is retryable, and three of them quarantine an
engine whose key is fine; `auth` sends the operator to re-enter a key that is not wrong. Test connection reads
`/v1/user/subscription` for the same reason, and a restricted key that may not read its own quota still passes,
since it can still speak.

**The mime is fixed at `audio/mpeg`** rather than read off the response as rhapsode's is: every format this
plugin asks for is MP3 (`pcm_*` has nowhere to go in `SEGMENT_CONTENT_TYPES`, on rhapsode's argument), so the
header could only differ by naming MP3 a way the store has no extension for.

**A voice PREVIEW is keyed on what the voice currently IS, not on what it is called.** `VoiceSampleStore.keyFor` folds in `SpeechVoice.spec`, an opaque token a plugin changes whenever the rendering would (`engineVoice@speed`), because the station voice id is exactly the part that does NOT change when an operator edits the mapping under it — the file claimed a remap minted a new key for as long as it existed and could not deliver it. The other half is the HEADER: `/voices/{id}/sample` revalidates instead of carrying a day of `max-age`, since the URL names a station voice and a browser answering the next click out of its own cache means the request never arrives. Measured — with the key fixed and the header not, a remap still played the old voice and the API logged no second render. `/segments/{id}/audio` keeps its `max-age`, where the id really does identify the bytes. A speech preview asked for with a delivery folds that in as well, but only a delivery the engine performs NOW: keyed on the word that was asked for, an ordinary reading rendered by an engine that dropped it would be filed under `frantic` and served back after the operator switched to a model that performs it, with the plugin, the voice and its spec all unchanged.

**The performance cues are EIGHT, and who may use which is a permission the host holds.** `SPEECH_CUES` was
four with a stated reason — "a cough or a sniff reads as illness rather than as delivery" — which is right
about somebody paid to talk into a microphone and exactly wrong about somebody on a telephone, where the
throat-clear IS the realism. So the vocabulary widened to what the engine actually names (minus `shush`, which
is aimed AT somebody in the room and is business rather than delivery) and the split moved app-side:
`PRESENTER_CUES` is the original four, `CALLER_CUES` is all of them, and both are intersected with what the
installed engine reports.

**A presenter's reactions REST for two breaks after one is used**, because the prompt asking for restraint was
measured and does nothing: in the week to 2026-11-06, nine of the twelve presenters with ten or more model
talk breaks put a reaction in more than half of them, most back to back, one in 41 of 43. A sigh in every
link is a tic by the third. So `BreakRequestBuilder` offers none while either of the presenter's own last two
breaks of this kind carried one (`reactionsResting`, `director/reaction.rest.ts`, read off the same
`BreakWriteRequest.own` the writer is shown), which caps it at one break in three. Withholding the offer alone
does not hold, because several sheets name `[sigh]` in their own diction and the engine performs whatever it
can: the talk break's guard is therefore built from `offeredReactions` as its pads are
(`AnswerGuard.reactions`), and an answer keeps only what it was offered. Absent there still keeps all four,
which is every other kind's guard as before.

**How much text one call may hold is the engine's to state, and an engine that says nothing is assumed to
have a limit rather than none.** `SpeechLimits.maxCharacters` is `listCues`' shape one method over
(`listLimits`, optional, asked per call, swallowed to a default), and it takes the OPPOSITE default for a
reason worth stating: an unclaimed cue is stripped and costs a plainer break, where an unknown ceiling that
turns out to be real is a request the engine REFUSES, which reaches `RenderSegmentJob` as an ordinary
`upstream` failure, indistinguishable from a broken plugin, and three of those in a row quarantine a healthy
engine. So a plugin that declares nothing gets `DEFAULT_SPEECH_MAX_CHARACTERS` (3000), which is under every
ceiling any engine this was written against documents, and `packParts` cuts to it at the strongest boundary
inside it: paragraph, then sentence, then word, then a hard cut, that last one only for a single token
longer than the whole ceiling, which is a URL rather than prose. Neither bundled plugin declares one yet, so both are packed at
the default; the number Kokoro documents is 4000 and putting it in is a one-line change once somebody has
checked it against a running server. **None of this is reachable from a break**: thirty words is the median and
the ceiling has never been in sight. It exists for reading somebody else's writing out, where the length is not
the station's to choose.

**Widening the list without narrowing the offer is how the presenter starts coughing**, which is why the
allowed set is a required parameter wherever a script is read back rather than a reach for the whole
vocabulary, and why every matcher built from the list orders the longest form first now that `clear throat` is
in it. The other half is that `readAnswer`'s tidying is `speakableScript` and BOTH paths call it: a production
beat never had it, so `the album is *The Soft Parade*` went to an engine that reads asterisks.

**Asterisks are emphasis, so the marks go and the words stay.** The strip used to delete every `*...*` run as a
stage direction, and the test for the fix above pinned what that produced: "The album is , and I love it."
Measured on 2026-09-15 over every answer the live station had captured (1,885 of them): 30 talk breaks carried a
`*...*` run, and not one was a stage direction. 28 were a title, an artist or an album in markdown italics and
2 were a stressed word. 17 of those scripts were written for air with a hole where the name had been ("Next up,
by The Verve Pipe"), and the break path refused others as `named-nothing` for naming a record the strip had taken out.
Under today's checks that is still 2 live breaks and 1 audition (`*Tornado Of Souls*`). So a run is now unwrapped
unless it reads as a stage direction, on the same stem list `(laughs)` is judged by. The title-only unwrap was
considered and is the weaker fix: half the runs were an album, a film or an ordinary word, which no record the
writer was shown would ever match. The known price is an italicised title carrying one of those words
(`*Beat It*`), which is 10 of the station's 1,388 tracks.

**How a line is READ has two halves, and only one of them crosses the boundary.** A voice's baseline is the plugin's own config: `plugins/chatterbox` has `exaggeration` and `cfgWeight` columns beside `speed`, because a number on that engine's scale means nothing to Kokoro. A break's reading is a WORD, `SpeechRequest.delivery` (`hushed` or `frantic`), and it crosses for the reason a cue does: the station asks in its own vocabulary and each engine translates, so a change of engine rewrites no row. The obvious shape was an `exaggeration` field on the request, which would have put one engine family's scale into the contract and tied every script to it. `listDeliveries` is `listCues`' twin, `SpeechService` drops an unclaimed delivery exactly where it strips an unclaimed cue, and Chatterbox's translation (`chatterbox.delivery.ts`) is a move on the voice's own dials rather than a fixed point, so a voice that is intense at rest stays more intense than its neighbours when hushed. Three things are load-bearing.

**On Chatterbox it is reactions or readings, never both, and the live station has reactions.** The `turbo` model performs the paralinguistic tags and DISCARDS both dials (upstream logs that it is ignoring them); `original` and `multilingual` read the dials and perform no tags. So the plugin gates on the resident model's `type` from `/api/model-info`, which `ensureLoaded` already fetches before every synthesis and now hands back rather than discarding, and it gates on an allowlist, since sending to an unknown build changes a rendering nobody predicted. Test connection says which of the two the loaded model does, because it is the only place an operator can learn that a dial they set is inert.

**A blank dial is not neutral.** An omitted field takes the server's own `generation_defaults`, and the station this was built against has `exaggeration: 1.3` there. So an ordinary line sends only what the row set, and a reading is worked out from the row's dial, else the server's configured default (read once from `/api/ui/initial-data`), else Resemble's 0.5. Taken from the textbook value instead, the live station's frantic reading would have been calmer than its ordinary one.

**The row keeps the reading and clears it with the words**, unlike `voice`: `segments.delivery` is written by `writeScript` every time (null when absent), nulled by a recast, and returned by `claimForRender`'s hand-written column list, which is the one read in that repository that `SEGMENT_COLUMNS` does not reach and the one `pads` once shipped missing from. Every take of a padded break carries it, since hushed before the drop and ordinary after would be two breaks.

## Making a voice

**The console makes a voice on the ENGINE, and never writes the plugin's voice table.** `GET /voices/making`,
`POST /voices/clips`, `POST /voices/blends` and `POST /voices/audition` (`VoiceMakingService`, all
`platform.manage`) reach a speech plugin through two optional methods, `listVoiceMaking` and `makeVoice`
(README § "Making a voice"). What comes back is an `EngineVoice`, the engine's own name, and the console shows
it with a link to the plugin's settings, where an operator maps a station voice onto it. The obvious finish
was to add the row for them, which would make the host a second writer of a plugin's config, the thing
"Nothing watches `plugin_configs`" in `apps/api/CLAUDE.md` exists to keep from happening. The audition is
`SpeechRequest.engineVoice`: the plugin speaks that voice as given, skipping its table, so a voice can be
heard before any station voice names it. Its audio is written under a one-off key in the sample store and
removed once read, so an audition is never a sample and never airs.

**A refused upload must not take the station's voice off the air**, which is why every call here goes through
`PluginInvoker` with `unaccounted`: `listVoiceMaking`, `makeVoice`, and the audition's `speak`, which
`SpeechService.speakAs` passes the flag down for. The breaker quarantines a plugin on its first non-retryable failure
(`config`, `auth`), and the same plugin is the one speaking every break: a 403 from a server that wanted a
management token would otherwise have silenced the station until somebody reloaded the plugin. An unaccounted
call here still respects an OPEN breaker (only `throughBreaker`, which signing a plugin in passes, goes past
one); it neither opens nor closes one. `make` maps a plugin's refusal
(`config`, `auth`, `forbidden`, `not_found`, `unsupported`) to 400 with the plugin's own message and anything
else to 502, and a failed audition answers the same way (503 for a busy engine). The audition was the one
first built counted, and it is the likeliest of the three to fail: an engine voice nothing maps yet is exactly
the one an operator mistypes, and Rhapsode answers an unknown voice as `config`, which quarantines at once. It
is also asked only of a plugin that makes voices, because any other would ignore `engineVoice`, speak its
default, and pass that off as the voice the operator asked to hear.

**What each engine can make is what its server can take, and nothing is built around a server that cannot.**
Rhapsode creates a voice from a clip, a voicepack read as data, or a blend, over its management route (loopback
or `management.token`, which the plugin holds as a `secret` sent only to `baseUrl`), and creating under an id it
has REPLACES. Chatterbox's server takes `.wav` and `.mp3` into its predefined voices and SKIPS a filename it
already holds while still reporting it uploaded, so the plugin checks the name first and refuses rather than
claim a replacement that did not happen. Kokoro has no upload route at all, so it offers blends and nothing
else: `blendRecipe` writes the expression, nothing is persisted, and the table holds the recipe as written.
Two things were left out on purpose. A Kokoro `.pt` voicepack could only arrive by writing into the server's
voices directory, and Kokoro loads those with `torch.load`, which would execute a pickle the console uploaded.
And cloning on ElevenLabs is somebody's real voice, which is a consent question rather than a missing route.

**`host.fetch` carries bytes for this, and `multipartBody` builds the form.** A body is `string |
Uint8Array<ArrayBuffer>`: the narrow buffer type is what Node's `BodyInit` accepts under TypeScript 6. The
helper picks a boundary that appears in no part and refuses a name or filename carrying a quote or a line
break, rather than escape one, because no server here needs either. A part's content type may hold quotes
(`codecs="opus"`) and is refused only for a control character. A clip's comes from the browser, so `uploadClip`
asks the same `isMultipartContentType` first and answers 400, where the helper's own throw would be a 502 that
blamed the server.

## Pads


**A character also has a SOUNDBOARD, and a pad is deliberately not a segment.** `deadair.pads` (migration
0023) is the rack — short sounds filled from `media/pads/<board>/`, exactly as the segment inbox is filled and
for its reason, though it is a LIBRARY rather than an inbox and carries no `inbox/` level: the content store
is rewritten from it by every boot scan, so this directory is the half a backup has to carry (`storage-env`,
[backup-and-restore](https://github.com/robert-dean/deadair/discussions/6)), and the container never had the extra level the dev default used to — and
`personas.soundboard` names a board, which is `voice`'s indirection one level down: the sheet names a SLOT and
the library says what it sounds like, so replacing the file under a pad changes what the station plays without
touching a persona or a script.

**It is its own table rather than a `segments.kind`**, and the reason is concrete: `readyKinds()` feeds
`ClockService`, which offers every ready kind as a bookable clock band, so a kind of `pad` would put an air
horn in the format-clock menu as an hour an operator can schedule around — the same failure the joined
production row had to have patched out of `listReady` and `readyKinds`. Six things are load-bearing.

**The identity is `(board, name)` rather than the checksum**, which is the whole difference from an ident:
`SegmentRepository.importFile` dedups on bytes because two files are two idents, where a board has a slot and
dropping a better air horn in under the same filename REPLACES what that slot holds, so the import answers
three outcomes and clears the old measurements with it.

**The cue rides inside the text** (`[sfx:airhorn]`) on `SPEECH_CUES`' stated argument — a sound happens at a
PLACE in a sentence — but it is app-side in `render/pad.cues.ts` rather than in the plugin SDK, because no
plugin ever sees one: the host reads it, strips it, and hands the mixer URLs.

**A pad's bytes live in the segment store, so `deadair.pads` is a claim on it.** `PadLibrary.ingest` writes
every pad through `SegmentStore.write`, and no segment row names those files, so `StorageRepository.segmentClaims()`
reads `segments` and `pads` together for every reader of that store: the nightly orphan sweep
(`storage.sweepOrphans`), the storage report and `scripts/media.sweep.ts`. A sweep that asked `segments` alone
took the whole rack a day after the last boot wrote it, and every break that hit a pad aired its words alone. A
pad whose bytes have gone comes back on the next boot scan or a re-scan of the library, both of which write
every file in the library into the store again.

**Two orderings are easy to get backwards and both were.** `keepPads` runs BEFORE `speakableScript`'s bracket
strip and the strip spares what it left, or a pad admitted afterwards is admitted into a script already
emptied of pads; and `transposeForSpeech` removes pads FIRST, because `SPARE_CUES`' character class contains
`[` and `]`, so a pad reaching it arrives at the engine as the bare text `sfx:airhorn` and is read aloud.

**Going first means the pad strip tidies for the lexicon too, so it closes only the gap a pad left.** Both
`withoutPads` and `keepPads` used to take the hits out and then close every space in front of `.,!?;:` in
the whole script. That glued `Produced by ?uestlove` into `by?uestlove` ahead of `applyPronunciations`,
whose matcher needs a non-letter on the left, so the entry could never fire (`.38 Special` likewise). Through
`keepPads` it reached the STORED script as well. `rewritePads` now takes each removed hit's own whitespace
with it and leaves a space only between words, closing onto punctuation only where that punctuation ends
something rather than opens a name.

**The hit is resolved at WRITE time onto `segments.pads`**, because a name is unique per board and only the
writer held the presenting character's board — a renderer resolving it again would have to ask who is
presenting NOW, which after a recast is somebody else with a different rack.

**The join is an improvement and never a requirement**, which is `StitchProductionJob`'s "`ready` either way"
one row down: no mixer, a refusal, a deleted pad, an unservable mime all fall back to speaking the script
whole with the cue stripped.

**A pad is mixed at a LEVEL, not at 0 dB.** Whoever made a pad mastered it, and an air horn is mastered
loud, so mixing each one at unity put it wherever its maker left it: twelve decibels over the words it
landed on, or lost under them. `padGainDb` (`render/pad.level.ts`) turns the pad's measured `loudnessLufs`
into a gain against `ASSUMED_SPEECH_LUFS`, and the two shapes of hit get different targets on purpose. An
OVERLAY sits `render.padLevelDb` under the words (six by default, which is a sound clearly heard as a second
thing and never louder than what is being said; eighteen under is where a music bed sits, which is a sound felt rather than heard, and a drop nobody hears; see § "Beds") and
rides `AudioOverlay.gainDb`. A STING is a part between two takes with nothing underneath it, so it is levelled
TO the words rather than under them and rides the part's own `gainDb` in `AudioJoin.parts`. Three bounds:
the figure is against the assumed speech level rather than a measured take, because the takes are spoken and
joined in one pass and the joined break is measured and levelled afterwards as a whole, which keeps the
ratio; the gain is clamped to `gain.ts`'s twelve, against a measurement of the wrong file; and a pad with no
figure at all gets no gain and sends exactly the request it did before any of this.

**A short pad is levelled by its PEAK**, because most of the rack has no loudness: BS.1770 gates in 400ms
blocks and a rimshot produces none, where the analyzer reports a true peak for anything with a sample in it.
`pads.peak_db` (migration 0071) keeps it, and `padLoudness` estimates the loudness as the peak less
`SHORT_PAD_CREST_DB` (16) at the moment a gain is wanted, so the stored loudness stays a measurement. Sixteen
is the station's own voice's peak-to-loudness ratio, measured, which is what makes the rest work: the drop's
PEAK lands `render.padLevelDb` under the voice's peaks, the comparison an editor makes by eye and the only one
a sound too short to gate supports. A measured loudness always wins, and stings take the same fallback. Pads
measured before the column existed are BACKFILLED by the boot scan, which already reads every file in the
library: an unchanged pad with no peak is measured again there, and never on the render path, so a break
waits on nothing. One that still answers without a peak (no analyzer, or a file of silence) is asked again
on the next boot. A boost is allowed where `gainFor` refuses one without a peak, because the
sidecar scales a join that crossed full scale back under it, so a lifted pad can only make the break quieter
before the station levels it, never clip it.

And **no pad landing means NO JOIN** — two takes still look joinable and are not, because the words were split
for the sole purpose of putting a sound between them, so joining them without it produces a silent hole
mid-sentence out of two separately-trimmed takes that no longer share their prosody.

**A preview hears the pad too, through the same join.** `PadJoiner` (`render/pad.join.ts`) is the one
place a hit becomes audio: `RenderSegmentJob` resolves the hit from its row and writes the result into the
segment store, and `POST /voices/preview` with a `soundboard` resolves it by name against that board and
keeps the result in the samples store. Sharing it is the point, since a preview that put the pad somewhere
else or at another level would be a demonstration of a different station. The preview's key carries every
pad's checksum and `padMixKey` (the gap, the overlay, the level and the duck), so a replaced pad or a moved
level is a new file rather than the old mix played back. The takes on the way land in the segment store as
a break's do, because the mixer fetches its parts from the content-addressed route. Anything that comes to
nothing (no pad on that board, no mixer, a refusal) falls back to the words alone, which is what the route
answered before; a take the engine could not speak is that route's 503 or 502, as it always was.

**A production BEAT can hit one too, and two rules do not transfer from the break.** A beat is sent to
`render.segment` like any other segment, so the join was already underneath it; what is new is the offer and
its budget. A CALLER is never offered a board — the fiction rather than a limitation, since the board is the
station's and in the studio, so a drop on a phone turn means either the caller keeps one at home or the HOST
hit it inside a beat the host does not own, and there is no row for that. And `MAX_PRODUCTION_PADS` is 2
rather than `MAX_PADS`' 1, because one-per-segment across twenty-five beats permits a drop on every turn — the
failure that constant exists to prevent, arriving through a door it does not cover — and it is enforced by
WITHDRAWING the offer, since each beat is its own model call and a budget in the prompt is a number nothing
can honour. A re-draft is re-offered EXACTLY what its row already hit, which is the only option that neither
lets the check pass overspend the budget nor has `speakable` strip the drop in silence. The deterministic
floor (`render.padEveryBreaks`, 4) applies to the DETERMINISTIC writer alone: a model shown the rack and
choosing not to reach for it has made a judgement about its own sentence, and appending a sound to words
somebody else shaped is two rules that disagree. Its spacing is counted from the rows rather than held in
memory, on `ReadLog`'s decision inverted — a read log has a twelve-hour half-life where this is a RHYTHM, and
a station restarted every hour would hit a pad on the first break every time.

**A talk break is offered the rack only some of the time, and the spacing is enforced by WITHDRAWING the
offer rather than by rewording the prompt.** `padRules` has always said "At most one in a break, and most
breaks want none", and measured on air it did nothing: over fourteen days of talk breaks (2026-10-21), a
host whose seven pads carried no cue hit one in 66 of 82 breaks, two hosts with cues on most or all of
theirs hit one in 30% and 20%, and a twenty-break audition of a host with two cued pads hit one in 17. A
model shown a soundboard reaches for it, because each break is its own call and "most breaks" is a
frequency no single call can see, which is the production beats' `MAX_PRODUCTION_PADS` argument arriving
for the break. So `BreakRequestBuilder.pads` asks `SegmentRepository.padInLastBreaks` whether any of the
last `render.padOfferEveryBreaks` (4) written talk breaks hit a pad, and when one did the break is handed
no `pads`, `stings` or `padUse` at all, which is also what makes `padRules` say nothing. Three choices in
it. It is counted from the ROWS, on the floor's restart argument. It asks about the last few rows rather
than counting back to the last hit as `breaksSincePad` does, so a brand-new station is inside no window
and its first break is offered the board, where the floor's count answers such a station with zero. And it
is over TALK breaks alone, the one kind whose shape offers a model a rack: a jingle ends on a sting every
time on purpose, keeps its `stings` whatever this says, and would otherwise hold the talk breaks' board
withdrawn forever. A window that cannot be read withholds the rack, since a break missing a drop it could
have had is the mistake nobody hears. Zero offers the rack on every talk break, as before. The floor is
untouched and keeps its own number: one is how often the station joins in by itself and the other how
often a character is allowed to, and an operator switching the floor off has not asked for a pad in every
break. An AUDITION mirrors the spacing over the run's own recorded scripts (`recentScripts`), since it
cannot read the station's segments and the station's last hit says nothing about the run, and a run
offered the rack at every transition measured a host the station no longer airs.

**A pad has THREE doors and one library, and the file on disk is what makes that true.** Dropping files in
`media/pads/<board>/` was the only way in, which is fine with a shell and is not fine on the production image,
where that directory is inside a container an operator reaches through whatever share they set up — so `POST
/pads` takes a multipart upload and `POST /pads/fetch` takes an address they typed.

**Every door goes through `PadLibrary.ingest`, which WRITES THE FILE into that directory**, and that write is
the one step in the seam that is not best-effort: the content store is rewritten from the library by every
boot scan and [backup-and-restore](https://github.com/robert-dean/deadair/discussions/6) carries the directory, so bytes that reached only the store
are a pad absent from every export and gone after a restore, with nothing logged. Four things are
load-bearing.

**The file is named after the NAME rather than after whatever arrived** (`<board>/<name>.<ext>`), because
`padNameOf` runs on the filename at the next scan and a sound saved as `Air Horn (2).wav` under the name
`airhorn` comes back as a SECOND pad; the same rule is why `padName` normalises a typed name identically to a
filename's stem, and why the console shows the derived `[sfx:…]` token before it sends anything.

**`pads.source` is now load-bearing** where migration 0023 left it as pure provenance: it decides whether the
console may DELETE a pad, since reject-not-delete is an argument about the scan re-reading the directory and
the answer to that is removing the file — which the console may do for a file it wrote (`upload`, `url`) and
may not for one the operator dropped in (`library`), because deleting somebody else's file is not a thing a
station does.

**`subdirectoryIsSafe` is checked inside the seam** rather than at each door, since what is wanted is that
nothing can escape the library root rather than that each caller remembered; it sits in `segment.store.ts`
because both audio libraries take a directory name from somebody typing, and a second copy of a path rule is a
second thing that can be relaxed by accident.

**What this repository SHIPS in `assets/pads/` is CC0 or nothing, and today it is nothing.** Everything
redistributed here has to carry a public-domain dedication or its equivalent; audio that merely requires
attribution is REFUSED rather than credited, because a radio station has nowhere to put a credit and the
obligation would travel silently to every self-hoster who pulls the image. `assets/pads/MANIFEST.json` is the
provenance record and is shaped by that: a `sha256` per file, because the claim is about bytes rather than
about a page, and an `uploader`, because CC0 on an upload site is self-asserted and who asserted it is the
only thing anybody can check later. It is empty deliberately rather than pending — sourcing verified
public-domain audio is a research task with a legal edge and nobody has done it — and the seam around it
(`PadLibrary.seed`, `PAD_ASSETS_DIR`, the `COPY assets/pads` in the Dockerfile) exists so that the day
somebody does, it is a file drop rather than a feature.

And **the URL door is USE rather than redistribution**, which is where that rule draws its line: an
operator naming an address is choosing a file exactly as dropping one in is, there is deliberately no
allowlist, and what the rule still blocks is a CATALOGUE — a console panel that searches a sample library is
this project steering somebody at files and vouching for them.

## Beds

**A music bed is a recording of kind `bed`, and it is fenced off from the shelf rather than given a table
of its own.** A pad needed its own table because its identity is `(board, name)` and a segment's is its
checksum; a bed is the other way round, an operator's recording with a checksum identity, an inbox folder
(`media/segments/inbox/bed/`), the upload and URL doors, and a show scope (`segment_scopes`), all of which a
segment already has. What it must NOT have is a segment's place on the shelf: `readyKinds()` feeds the format
clock, so a held bed would make "bed" a bookable band, and a band naming it would air a bed on its own between
two records. So `listReady` and `readyKinds` both exclude `BED_KIND`, and beds are read only through
`SegmentRepository.listBeds`. The one place a bed airs as an item of its own is in front of a hard marker the
order reaches early, where it fills the wait and is cut at hand-over to end on the marker's time, never played
at its full length (see [`breaks.md`](breaks.md) § "Hard markers"). The CC0-or-nothing rule in § "Pads"
applies unchanged: the image ships no beds.

**The bed is chosen when the break is PLANNED and kept on `segments.bed_segment_id`,** for the pad's
write-time reason one stage earlier: only the planner knows which show a break airs in (`onAir`, the lineup's
slot and presenter), and a render asking again would ask who is on NOW. `BedPicker` reads the beds once per
planting pass, lazily, and deals them out with `chooseBed`: the show's own first, the beds scoped to nobody
when it has none, another show's never (the recording rule in `BreakPlanner.ownFirst`), avoiding the bed the
last break of the pass had where there is another. Only breaks the station WRITES get one (the station's own
talk breaks, written bands, a programme's introduction). A recording off the shelf was produced already, a
requested break may be an interruption spoken over a record, and a production is one programme rather than
breaks. A read that fails plants the breaks without a bed. Because the choice is made at planting, switching a
show's beds off (`StationLineupRules.beds`) dries the breaks planted from then on, and the ones already in the
order (about an hour of them) keep the bed they were planted with. `addSegmentToOrder` refuses a bed outright,
and refuses a bedded break as a talk-over, for the two reasons above and below.

**A bedded break is never talked over a record**, because a record is a bed already and music over music is
the one mix nobody wants. The director's talk-up and talk-out candidates both skip a row with a bed, and
`BreakRequestBuilder` offers such a break no talk-up or talk-out budget, so the writer is not asked to aim at
an intro it will never air over.

**The bed is laid AFTER the words are made, as a second join.** `RenderSegmentJob.underBed` hands the mixer
the finished voice (one take, or the padded join) as a single part with `AudioJoin.bed`: a span rather than an
anchor, running `BED_LEAD_MS` before the first word and `BED_TAIL_MS` after the last, looped or cut by the
sidecar to fit and faded at both edges. It is levelled `render.bedLevelDb` under the assumed speech level
(eighteen by default) from the bed's measured loudness through `bedGainDb`, which differs from `padGainDb`
twice on purpose: it always answers, assuming a streaming master (`ASSUMED_BED_LUFS`) for a bed nobody
measured, since a bed left at its master is a record under the words; and its floor is far below `gain.ts`'
twelve, because eighteen under is the ordinary case for a bed and a loud master needs thirty down. The words
are not ducked: a bed is quiet by being mixed quiet, and a duck riding every pause would pump.

**And the bed is never a requirement**, which is the pad join's rule again: no mixer, a refusal, a bed
deleted since (`on delete set null` clears the row's reference), one not ready, a media type the store cannot
hold, and a thrown error all answer the words as they were. A break that loses its bed is a break.

## Segments and their stages

**A segment carries a state per STAGE** — `planned → writing → written → rendering → ready`, with `failed` off the side — because making a break is two jobs with different failure modes: `WriteBreakJob` decides the words and `RenderSegmentJob` produces the audio, each claiming the row with a conditional update so a duplicate send is free. `claimForRender` starts at `written`, which is what makes a retry after a failed render re-speak the words already on the row instead of paying a writer to invent different ones. A render the engine turned away as `unavailable` is not a failure at all: the job hands the row back to `written` with none of the three attempts spent, and `BreakPlanner.retryRenders` finds it through `SegmentRepository.handedBack`, which asks for rows whose LAST transition came out of `rendering` so that a break the writer has only just finished is not mistaken for one. It is asked for again on every boundary while it is inside the write-ahead window. Until 13 September that sweep read only `failed` rows, so every break a cold Chatterbox turned away at the start of a session sat at `written` until the director passed over it at its slot. Throughout, **a segment that is not `ready` is skipped, never waited for**, which is what keeps a broken renderer from ever costing the station silence.

**The SEGMENT inbox has the same two doors, and the two rules that differ are both about what a segment IS.**
`POST /segments/upload` and `DELETE /segments/{id}` sit beside the scan and write into the same directory, on
the archive argument above — [backup-and-restore](https://github.com/robert-dean/deadair/discussions/6) carries the inbox and the boot scan rewrites
the store from it. What does NOT carry over is the naming: a pad's identity is `(board, name)` and a segment's
is its CHECKSUM, so a second file under one name REPLACES a pad's slot and is a second SEGMENT. Writing it
over the first would leave that row's `source_path` naming somebody else's bytes and the archive carrying
those in place of the audio it plays, so `SegmentLibrary.ingest` writes `-2` beside it and leaves a
byte-identical file exactly where it is. And where a pad may only be deleted by whoever wrote its file, **any
`library` segment may be**: a pad can be REJECTED and a segment cannot, so refusing here would leave an
unwanted ident unremovable by any route while staying `ready` and therefore bookable through `readyKinds()`. A
`render` segment is refused instead, since the running order names it and `script_history` holds what was
written for it — the way to have it again is a re-render.

**A third source is `syndicated`: an episode of somebody else's programme**, fetched from the address its
feed named and written by `SegmentRepository.createSyndicated` born `ready`. It is kept off the shelf by
`listReady` and `readyKinds` for the joined production row's reason, since it airs once at its show's slot
rather than whenever a band draws its kind, and it has none of `importFile`'s checksum dedupe, because its
identity is the episode and not its bytes. See [`podcasts.md`](podcasts.md).

**Nothing guards the live running order**, deliberately: `toPlayerItems` skips a segment it cannot find, which
is the path a not-ready segment already takes, and reaching from render into the director to ask permission
would invert the module order for a case that is already benign. The one thing the console must say out loud
is the KIND, because `readyKinds()` feeds the format clock and a kind nothing else uses becomes a bookable
hour in silence.

## A copy to share

**`GET /segments/{id}/audio?rendition=share` answers a small copy of a segment's audio for a listener to send
on**, and the Android app's share button on a row of "What it said" is what asks for it. The original is
whatever the speech engine produced, often wav at three megabytes a minute, which a plain MMS will not carry.
The copy is AAC in an `.m4a`, mono at 64 kbps (`SHARE_BITRATE_KBPS`, `SHARE_CHANNELS` in
`segment.share.store.ts`), so a minute is about half a megabyte.

**Sharing one beat of a production sends the whole production**, once its beats have been joined
(`RenderService.shareableWhole`). The script history is written per beat, since each turn is one model call
in one voice, so every client's share button reaches a beat's id first, and on its own that sent one
presenter's line out of a banter or a phone-in. The joined row is what aired and the only file that is the
conversation. Before the join, or where it never ran or has no audio, the beat's own audio is shared, since
half a conversation is better than a 404. Only `share` is redirected: `original` is what the player asks
for, and it must answer exactly the segment that was committed.

**`rendition` names a purpose, never a format**, and it is a closed enum (`original`, the default, or
`share`). The station decides what `share` means, so the encoding can change without any client changing, and
the next purpose is one more value. Two designs were turned down: `Accept` negotiation names a format rather
than a purpose, needs `Vary`, and cannot be set by a plain link; open `format` and `bitrate` parameters make
the station a general-purpose encoder with a cache entry per combination. The URL differs per rendition, so
the day-long `max-age` stays correct and the copy's ETag is its own key.

**The encode is the sidecar's**, because encoding does not happen in Node: a `transcode` plugin capability,
answered by the bundled analyzer through the sidecar's `/transcode`, which runs ffmpeg's native `aac` encoder
and never `libfdk_aac` (non-free; `analysis/README.md` § "The rule, stated once"). Its own capability and its
own provider key (`render.transcodePluginId`) on the mixer's argument: a capability is the unit of selection.
`SegmentShareService` asks for it against the station's own SIGNED URL for the original, which is what the
sidecar can reach and what is certain to be the bytes that aired, and pipes the answer into the store. With
nothing that can encode, or an encoder that answers `unsupported`, the route says 503; an encode that failed
is a 502. Two requests for the same copy make one encode (an in-flight map keyed by the copy). A failed encode
counts against the analyzer's breaker like a failed join does; `unsupported` does not, being resource-scoped.

**The copy is cached in its own store and swept.** `SegmentShareStore` sits at `SEGMENT_SHARE_DIR`
(`media/share-copies`) beside the voice samples rather than inside the segment store, for their reason: a copy
has no row, so it cannot be planned, named by a lineup or aired, and a separate root makes that a filesystem
fact. It is keyed by the SOURCE checksum and the encoding, so new audio is a new copy and identical audio
shares one. Unlike the voice samples, anybody signed in can mint one, so `render.prune_share_copies` removes
each copy nobody has asked for in `render.shareCopyDays` (seven by default), and a hit refreshes the file's
mtime so the age runs from the last request. **There is no "keep forever"**: the window is clamped to at
least a day, because these are a cache and every one can be made again. The sweep also removes the store's own
`.tmp-` leftovers older than an hour, which `list()` deliberately reports without a path in a shared store.

**Two things on the way in were not obvious.** The generated router validates the query STRICTLY, and
Liquidsoap's signed URL carries its token as `?t=`, so the first version of this answered every break the
station pulled with a 400; `signed.audio.middleware` now takes the token off the query once it has checked
it, and `render.router.test.ts` holds a signed fetch to a 200. And a miss holds the request for as long as the
encode takes, so `GET /segments/{id}/audio` is transaction-exempt (`segmentAudioExemption`), on the art
route's argument: a pooled connection held across a minute of sidecar work, on a path that writes no row.

## How a word is said

**Outside English, a script reaches the engine unrewritten.** `transposeForSpeech` takes the station's
language and skips `saySymbols`, `sayNumbers` and `sayInitialisms`, the three passes that write English
words into the text (and `sayShouting`, which trusts `sayInitialisms` to have spelled out the capitals that
are letters): a German voice handed "nineteen eighty-four" says it in English, where handed `1984` its
own normaliser reads it in German. `settle` keeps `&`, `$` and `%` in that case, because in English it drops
them only after `saySymbols` has turned them into words, and dropping them unread turns "50%" into "50". The
gloss entries are left out too (`PronunciationRepository.active(['operator'])`), since they are English
respellings and a German voice reads "Shar-day" as German; an operator's own entries still apply. And a short
lower-case aside in asterisks or brackets (`*lacht*`, `(seufzt)`) is stripped as a stage direction, since the
English list does not know the word and a title in italics is capitalised.

**The request carries the language, and the engine is asked whether it speaks it.** `SpeechService`
puts the station's language on every `SpeechRequest` that is not English, keeping one a caller already set.
A plugin that implements `listLanguages` is asked once per engine and language, and a station language it
does not list is a WARNING and never a refusal: an engine wrong about itself would otherwise be silenced by
the one thing the station cannot check. Rhapsode sends the language only to a build that lists it, and
Chatterbox only to its multilingual build, because both servers refuse or ignore one they do not know and a
refused line is a lost break. Rhapsode lists the intersection over every build its voice table reaches, the
opposite of its cues, because a union would hide the one English-only voice the warning is for.


**How the station SAYS a word is a row, and most of them were written by somebody else.** The lexicon left
`render.pronunciations` for `deadair.pronunciations` on the format clock's argument: an entry that arrives
from somewhere carries the article it came from and the sentence that says so, it can be REJECTED in a way
that has to outlive the next pass, and none of the three fit on a line with an arrow in the middle of it.
`applyPronunciations` is untouched and still the whole matcher — one alternation over the script, longest
written form first — and the parser went with the setting, since a row cannot be malformed. Where the entries
come from is `pronunciation.gloss.ts` over the articles the fact store already holds: English Wikipedia prints
a pronunciation key in the lead of exactly the articles that want one, and reading it costs no request to
anybody. Only the RESPELLING forms, and that is measured rather than cautious — of 539 stored articles 34
carry a bare respelling and 9 the quoted form, both of which an engine reads as they stand, while two carry
IPA, which it cannot, and a hunt for slash-delimited IPA matches 86 documents of `CD/DVD/Blu-ray` and `June
16/17/18`.

**The difficulty is that a gloss is not automatically about the name beside it**: `Madonna ( chih-KOH-nee)` is
about Ciccone, `Stevie Wonder ( STEEV-lənd)` about Steveland, and roughly half gloss one word of two — not
reliably the surname, since `Aretha Franklin ( ə-REE-thə)` glosses the first name. So the written side is
chosen by RESEMBLANCE over a consonant skeleton (a respelling and a spelling disagree about vowels by design
and agree about consonants), and `CONFIDENCE_BAR` decides whether the station says it unasked or proposes it:
0.5 puts one wrong entry on air, 0.7 makes seven right ones wait, so it sits in the middle of the plateau at
0.6 and `pronunciation.gloss.test.ts` is the record of that sweep. Three smaller things are load-bearing. The
schwa is spelled out, because no engine knows what `lə-VEEN` is, and the untouched original is what becomes
the evidence. `rejected` is a STATE rather than a deletion, because the pass re-reads an article whenever a
plugin hands over a new copy of it and a deleted proposal would come back forever. And the entry is written
BEFORE the document is marked read, which is the opposite of how a claim and its mark land together — they
share one transaction and these two repositories cannot, so the only question is which way a crash falls, and
marked-first loses a proposal for good where written-first re-reads and `holds` recognises it. The same
pattern is why `fact.lead.ts` strips a keyword-less parenthetical now: thirteen claims in this station's store
read `Lynyrd Skynyrd ( LEH-nerd SKIN-nerd) is an American rock band` and were being spoken that way.

**What an entry says is held out of every pass after the lexicon, and until 15 September nothing held it.**
The lexicon's own comment promised that `spoken` reached the engine untouched, so an operator on Kokoro could
write its inline phoneme markup there, while `applyPronunciations` ran second of six and the other four went
over its output as though it were more writing. `[Jordache](/ʒɔrdæʃ/)` came out of `settle` as `Jordache(
ʒɔrdæʃ )`, and, more to the point for a table the station fills itself, the gloss pass's capitalised
syllables were read as initialisms: `UN-guhr` reached the engine as `U N-guhr`. The obvious fix was to say
in the comment that a spoken form must be a plain respelling, and that answers neither case, because the
second one IS a plain respelling. So `transposeForSpeech` parks each spoken form on one private-use code
point while the later passes run and puts it back after `settle`. Not a sentinel spelled from characters:
`settle`'s own comment is the record of `#CUELAUGH#` losing its hashes to the drop-list, and a single
code point no pass has in its vocabulary has no inside to reach into. `tidy` removes any private-use
character a script arrives with, so the only ones present at the end are the station's, and
`modifiesWhatFollows` reads a held entry as a word, since `a $20 P!nk shirt` read singular when the name
was still letters.

**An entry can be heard before it is said, and that is its own route rather than a speech preview.**
`POST /pronunciations/sample` takes the entry's words, not its id, and speaks the written form with that
entry handed to `SpeechService.speakAs` ahead of the station's lexicon (replacing any station entry for
the same written form), so a proposal, a turned-down row and a respelling still being typed can all be
heard. `/voices/preview` could not do it either way: it applies only the ACTIVE lexicon, and handed the
spoken form as plain text it runs that form through the very passes `hold` exists to keep it out of, which
is `UN-guhr` becoming `U N-guhr` again. The entry is part of the sample key, so an adjusted respelling is a
new file rather than the first attempt played back.

**A shouted run of capitals is read as words, and a lone capitalised word is not.** A model asked for a
burst of intensity writes it in capitals whatever the prompt says, and an engine spells a capitalised word:
Garth's `THE DRUMS ARE SO LOUD!` aired as "D Rums" in every break he had on 20 October. `sayShouting`
title-cases a run of two or more capitalised words after `sayInitialisms`, so `BBC` inside the shout is
already single letters and a word touching a slash, an ampersand, a hyphen or a digit (`AC/DC`) stays as it
is. A LONE word is left alone on purpose, because it is far more often a name than a shout, and nothing here
knows that `ABBA` is a word and `MGMT` is letters.

**What a symbol stands for goes after the whole of what it names, and for `$` that was measured wrong twice.**
`saySymbols` marks the currency where the digits stop, which is right for `$5.99` and wrong for every amount
whose size is a separate word: `$17.1 Billion` went to the engine as `17.1#DOLLARS# Billion` and **aired as
"seventeen point one dollars billion"**, four times across two stories. The pass reaches as far as the scale
word now (`MONEY`), and it treats the two ways of writing one differently on purpose — a spelled `billion` is
consumed and kept exactly as the writer capitalised it, an abbreviated `$100K` is REPLACED by the word, because
consuming that one alone leaves `100K dollars` for an engine to guess at, which is the same bug one step
quieter. What holds bare letters like `m` and `b` to meaning million and billion is position: they are read
only in the two characters after a `$`, and the `\b` behind them is what stops `$5 million` being eaten by the
letter branch and `$99.99 Plaud` being read as a scale at all.

**A comma inside a figure is either a separator or the sentence's, and the digits may only take the first.**
The same regex ended on a comma as happily as on a digit, so a price closing a clause swallowed the clause's
punctuation and the currency landed behind it: `$750, save almost $500` **aired as "750, dollars save"**.
Grouping the separator with the three digits it separates tells them apart at no cost, since a comma followed
by anything but three digits was never a thousands separator. Both readings are pinned by
`speech.transpose.test.ts` against the sentences the live station actually wrote.

**And money sits in two positions, which English says differently.** Standing on its own it is plural
("Meta will pay 17.1 billion DOLLARS"); in front of the thing it describes it is singular ("a 100 billion
DOLLAR spaceport"). The pass read everything as the standing one, so every price attached to a noun came out
as "a 100 billion dollars spaceport" and "a 103,000 dollars fee" — grammatical nonsense in the position a
listener is most likely to be paying attention. `modifiesWhatFollows` decides it from the word after the
amount, and **the direction it reads from is the whole design**: what an amount describes is a NOUN, an open
class nothing can enumerate, while what follows a standing amount is a preposition, an auxiliary, a pronoun or
an adverb — closed classes, finite, listable. So `NOT_A_THING_MONEY_BUYS` names what cannot follow
attributively and everything else is taken to be the noun, which is `settle`'s own argument about its
drop-list one pass along: matching what to keep has no gap, matching what to drop always does.

What that can get wrong is one direction only. A verb or adverb missing from the list reads as a noun and the
amount before it goes singular — "500 dollar will be spent" — and the list is where that is fixed; a first
pass of it forgot `back` and `last`, which the tests caught as "$5.99 back then" and "$100K last month".
Nothing in the list can fail the other way, because every word in it is one no amount has ever described.
Punctuation and the end of the script both read as standing, since "349.99 dollar." would be wrong in the most
audible place there is.

**`£` and `€` take the same road, and stop at a decimal comma.** `MONEY` reads all three symbols and the marker
carries the currency (`#POUNDS#`, `#EURO#`), so scale, plural and modifier behave exactly as they do for `$`.
Pence and cents are not read, because `$` does not read them either. What `£` and `€` do that `$` does not is
refuse: `€12,50` read by those digits is `12` and then a comma, "12 euros,50", which is a different fact rather
than a mispronunciation, so a comma or a dot with a digit behind it that did not group into the figure leaves the
whole amount untouched. That is also why neither symbol joined `SPARE_CUES`: the ones still there by then are on
amounts the pass refused, where the symbol is all that says the figure is money.

**A meridiem is spelled, and only straight after an hour.** `sayNumbers` takes `8pm`, `8:30pm`, `8.30 PM` and
`8 p.m.` first, before the clock face, because `\b` holds the clock pass off `8:30pm` and because it would
otherwise say `8:00 PM` as "eight o'clock". The letters come out spaced (`8 P M`), which is what the file says a
letter is and what `sayInitialisms` already made of `p.m.`. A bare hour, a space and a lower-case `am` is left
alone because that is the verb ("number 3 am I"); `AM`, `pm`, `3am` and `3 a.m.` are not. Nothing here overlaps
`clock.words.ts`, whose phrasings carry no meridiem by design.
