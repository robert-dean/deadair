options {
    keys: {
        area: render
    }
    services: {
        RenderService: "#src/modules/render/render.service.js"
    }
    security: {
        policy: platform.view
    }
}

# Segments: the things the station plays that are not records. An ident, a stinger, a talk break,
# later a whole show episode. Its own area rather than an operation under /playout, because the
# running order merely NAMES one: a segment exists, and is worth keeping, whether or not any lineup
# currently holds it.

# The POST writes a `planned` row and sends `render.segment` to speak it, so it answers as soon as
# the row exists rather than waiting on a synthesis. The segment comes back in the state it is
# actually in, which is `planned` every time: a caller polls the GET to watch it reach `ready`, and
# one that never gets there is skipped by the director rather than airing as silence.
#
# It takes platform.manage rather than the file's platform.view floor, because planning a segment is
# an operator action that spends somebody else's compute. That rationale lives out here because the
# formatter used to eat comments inside a `security` block; since core 0.26 it does not, and the
# note could sit on the POST's own `security:` instead.
operation /segments: {
    get: { # Everything the station can play that is not a record
        name: List segments
        service: RenderService.listSegments
        response: {
            200: {
                application/json: SegmentList
            }
        }
    }
    post: { # Plans something for the station to say, and starts rendering it
        name: Create segment
        service: RenderService.createSegment
        security: {
            policy: platform.manage
        }
        request: {
            application/json: SegmentCreate
        }
        response: {
            201: {
                application/json: Segment
            }
        }
    }
}

# Takes a recording in from the browser.
#
# The file lands in the inbox directory as well as in the content store, because the store is
# rewritten from that directory by every boot scan and an archive carries the directory -- so a
# segment that existed only in the store would be missing from every export, silently.
#
# Its own verb rather than a second mime on `POST /segments`, which writes a `planned` row from a
# SCRIPT: folding them together would give one service method two unrelated jobs and one SDK method
# a body that is either a form or an object
operation /segments/upload: {
    post: { # Takes a recording in from the browser and puts it in the library, ready to air
        name: Upload segment
        security: {
            policy: platform.manage
        }
        service: RenderService.uploadSegment
        request: {
            multipart/form-data: SegmentUpload
        }
        response: {
            201: {
                application/json: Segment
            }
            400:
            413:
            415:
        }
    }
}

operation /segments/scan: {
    post: { # Takes whatever audio is sitting in the inbox directory into the library. Safe to repeat: a segment is identified by its audio, so the same recording arriving twice is one segment
        name: Scan the segment inbox
        service: RenderService.scanLibrary
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: SegmentScanResult
            }
        }
    }
}

# Everything the station has ever written, including what it decided not to say.
#
# One row per write ATTEMPT rather than per break, so a model that declined and the floor that
# covered for it are two entries. Read-only and it stays that way: this is the record of what
# happened, and a record somebody can edit is not one.
#
# `platform.view` like the rest of the file, on the activity feed's argument: every field here is
# the station's own writing about its own records. The one thing that is not is `prompt` and `raw`,
# which are the station's own prompt and the model's answer to it, written only while
# `llm.captureWrites` is on and still nobody else's text.
operation /scripts: {
    get: { # What the station has written lately, newest first, one page at a time
        name: Read script history
        service: RenderService.readScriptHistory
        query: ScriptHistoryQuery
        response: {
            200: {
                application/json: ScriptHistoryPage
            }
        }
    }
}

# The roster's view of the same table `/scripts` pages through: every write attempt in a recent
# window, counted by outcome per presenter.
#
# It lives beside the history rather than with the personas because this is the render module's
# table and a personas-area service reaching into it would invert who owns the rows. What reads it
# is a page about characters; what holds it is the record of what was written.
#
# One row per persona that ATTEMPTED anything, plus one keyless row for the attempts made while
# nobody was presenting, which is an ordinary state — leaving it out would make these counts
# irreconcilable with the page next door. A persona that has written nothing has no row at all,
# because the table cannot report what is not in it, and the console already holds the roster.
# What the operator thought of one attempt.
#
# A PUT rather than a POST because one station holds one opinion per attempt: saying it again
# replaces it rather than accumulating a history of moods, which is what the table's primary key
# enforces underneath.
#
# It rates the ATTEMPT rather than the break, the persona or the phrasing, so the floor's own lines
# can be judged as well as the model's — every narrower verdict is a group over rows that already
# carry all four.
operation /scripts/{id}/rating: {
    params: {
        id: uuid
    }
    put: { # What the operator thought of this attempt. Nothing acts on it automatically
        name: Rate script
        service: RenderService.rateScript
        security: {
            # Reading back what the station wrote is a view; having an opinion about it is an
            # operator action, so this takes `platform.manage` rather than the file's read floor.
            # The three catalog rating verbs override their own file's floor the same way.
            policy: platform.manage
        }
        request: {
            application/json: ScriptRatingInput
        }
        response: {
            200: {
                application/json: ScriptAttempt
            }
        }
    }
}

operation /scripts/summary: {
    get: { # Write attempts by outcome, per presenter, over a recent window
        name: Read script summary
        service: RenderService.readScriptSummary
        query: ScriptHistorySummaryQuery
        response: {
            200: {
                application/json: ScriptHistorySummary
            }
        }
    }
}

# Whether the breaks that passed every check were any good: the decline reasons beside the operator's
# ratings, per presenter and per kind. A sheet is tuned by hand from this, and nothing acts on it.
operation /scripts/performance: {
    get: { # Outcomes, decline reasons and ratings, per presenter and kind of break
        name: Read script performance
        service: RenderService.readScriptPerformance
        query: ScriptPerformanceQuery
        response: {
            200: {
                application/json: ScriptPerformance
            }
        }
    }
}

operation /voices: {
    get: { # The voices the station can be asked to speak in
        name: List voices
        service: RenderService.listVoices
        response: {
            200: {
                application/json: VoiceList
            }
        }
    }
}

# The same sample, for the voice the plugin uses when nothing names one.
#
# A route of its own because the id of that voice is the EMPTY STRING — that is what an absent
# `segments.voice` means and what the plugin's own list calls `Default` — and a path segment cannot
# be empty: `/voices//sample` is not the sample route with a blank id, it is a URL that matches
# nothing, which is why the one row on the voices page an operator is most likely to press first
# answered 404 for as long as the page has existed.
#
# A reserved word in the path was the alternative and was rejected: a station voice is whatever the
# operator called it in the plugin's own table, so any word this reserved could be one they had
# already used.
operation /voices/sample: {
    get: { # A short line spoken in whichever voice the plugin falls back to
        name: Get default voice sample
        service: RenderService.getDefaultVoiceSample
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
                headers: {
                    cache-control?: string
                    etag?: string
                }
            }
            # As the route below, and produced the same way: by the conditional-GET middleware from
            # the ETag rather than by the service.
            304:
        }
    }
}

# A preview, never something that can air: samples live in their own store, have no row in
# `deadair.segments`, and so cannot be planted by the break planner or named by a lineup.
#
# Rendered on the first ask and cached under a key derived from the plugin, the voice and the fixed
# sample line, so remapping a voice mints a new key rather than serving the old one back. The first
# click therefore waits for a synthesis and no later one does.
#
# Unlike `/segments/{id}/audio` this is not gated by `signed.audio.middleware`: that route is fetched
# by Liquidsoap on a signed URL, and nothing but a signed-in operator ever fetches this. The console
# reads it through the SDK and plays a blob, because a bearer token cannot ride on an <audio src>.
operation /voices/{voiceId}/sample: {
    params: {
        voiceId: string
    }
    get: { # A short line spoken in one voice, so an operator can hear it before choosing it
        name: Get voice sample
        service: RenderService.getVoiceSample
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
                headers: {
                    cache-control?: string
                    etag?: string
                }
            }
            # As the segment audio route: produced by the conditional-GET middleware from the ETag
            # rather than by the service, so it is documented here and not returned there.
            304:
        }
    }
}

# A rehearsal, heard. The sample route above with the caller's own words in place of the fixed line:
# rendered through the same store, so it has no row in `deadair.segments` and cannot be planted or
# named by a lineup, and cached under a key that includes the text, so replaying one line is free.
#
# A POST rather than a GET because it can spend a synthesis and a script does not belong in a URL,
# where it would land in every access log between here and the browser. `platform.manage` for the
# first of those reasons: this is an operator action that costs somebody's compute, like planning a
# segment.
operation /voices/preview: {
    post: { # Speaks the caller's words in one voice, so a break can be heard before it is written for air
        name: Preview speech
        security: {
            policy: platform.manage
        }
        service: RenderService.previewSpeech
        request: {
            application/json: SpeechPreviewRequest
        }
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
            }
        }
    }
}

# Making a voice on the speech server, so an operator needs no shell on the box to give the station a
# new one. What can be made is each plugin's to say, because it is whatever its server takes: a clip
# to clone, a voicepack, a blend of voices it already has. The station never writes a plugin's voices
# table: mapping a station voice onto the result stays the operator's, in that plugin's settings.
#
# `platform.manage` throughout: these write files onto somebody's server, and the audition spends a
# synthesis.
operation /voices/making: {
    get: { # What each speech plugin can make a voice from right now
        name: List voice making
        security: {
            policy: platform.manage
        }
        service: RenderService.listVoiceMaking
        response: {
            200: {
                application/json: VoiceMaking
            }
        }
    }
}

operation /voices/clips: {
    post: { # Makes a voice on the speech server from a clip or voicepack uploaded from the browser
        name: Upload voice clip
        security: {
            policy: platform.manage
        }
        service: RenderService.uploadVoiceClip
        request: {
            # The parts are documentation, as `/pads`: a multipart body reaches the service as the raw
            # parser, and the service checks every field itself.
            multipart/form-data: VoiceClipUpload
        }
        response: {
            201: {
                application/json: VoiceMade
            }
            400:
            404:
            413:
            415:
            502:
        }
    }
}

operation /voices/blends: {
    post: { # Makes a voice on the speech server from a blend of voices it already has
        name: Blend voices
        security: {
            policy: platform.manage
        }
        service: RenderService.blendVoices
        request: {
            application/json: VoiceBlendRequest
        }
        response: {
            201: {
                application/json: VoiceMade
            }
            400:
            404:
            502:
        }
    }
}

# Hearing a voice no station voice names yet: one just made, or a blend being built. Rendered fresh
# every time and kept nowhere, because a server re-making a voice under the same name is the ordinary
# case and a cached audition would play the old one back.
operation /voices/audition: {
    post: { # Speaks a line in an engine voice, before any station voice is mapped onto it
        name: Audition engine voice
        security: {
            policy: platform.manage
        }
        service: RenderService.auditionVoice
        request: {
            application/json: VoiceAuditionRequest
        }
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
            }
            400:
            404:
            502:
            503:
        }
    }
}

# Removes a segment the operator gave the station, and the inbox file behind it.
#
# `library` only. A RENDERED segment is the station's own speech: the running order names it,
# `script_history` records what was written for it, and the way to have it again is a re-render
# rather than a re-upload -- so this refuses one rather than offering a second meaning of the word
operation /segments/{id}: {
    params: {
        id: uuid
    }
    delete: { # Removes a recording and the inbox file behind it, so the next scan does not read it back in
        name: Delete segment
        security: {
            policy: platform.manage
        }
        service: RenderService.deleteSegment
        response: {
            200: {
                application/json: SegmentList
            }
            404:
            409:
        }
    }
}

# Scoping a recording to shows and presenters. Its own route rather than a field on the upload, because a
# recording already on the shelf needs scoping too and the upload's form fields are capped. A PUT of the
# whole scope rather than add and remove verbs, because the console holds the whole list in one picker.

operation /segments/{id}/scope: {
    params: {
        id: uuid
    }
    put: { # Sets which shows and presenters a recording is for. An empty scope makes it a recording for every show
        name: Scope segment
        security: {
            policy: platform.manage
        }
        service: RenderService.scopeSegment
        request: {
            application/json: SegmentScope
        }
        response: {
            200: {
                application/json: Segment
            }
            400:
            404:
            409:
        }
    }
}

# Where a break's facts came from: the stored claims its writer was handed, each with the page and the
# span that state it, and whether the station's own read-back found the words saying it. Copied when
# the break was written, so a claim gone with its record still answers here. An unknown segment, or
# one that was handed nothing, answers an empty list, as `/scripts?segmentId` does.

operation /segments/{id}/sources: {
    params: {
        id: uuid
    }
    get: { # The stored facts a written break was handed, the ones it said first
        name: Read segment sources
        service: RenderService.readSegmentSources
        response: {
            200: {
                application/json: SegmentSourceList
            }
        }
    }
}

# `security: none` here is not an absence, and it is not "anyone may have this". Liquidsoap fetches a
# segment with a headerless GET from another container, so a policy, which evaluates against a
# session, cannot be the gate; `signed.audio.middleware` is, and it admits a URL carrying a token cut
# over the path with the bridge secret (`playout.audio.token.ts`, the shape the shim's track URLs
# already have) or a session holding the file's read floor, which is what the console's SDK fetch
# presents. For a long time the route was simply open, on the argument that the mount broadcasts the
# same audio to anyone: it does not, and the argument was retired with `/playout/audio/{sourceId}`,
# which was a full-length record fetched through the operator's credentials for whoever asked.
# A route added to that middleware's list has to be one of these, and the test beside it checks that
# every `security: none` operation in this area is either there or under the bridge.
operation /segments/{id}/audio: {
    params: {
        id: uuid
    }
    get: { # The audio of one segment
        name: Get segment audio
        service: RenderService.getSegmentAudio
        security: none
        query: SegmentAudioQuery
        response: {
            200: {
                # Every format the segment store holds. The service returns `contentType` and the
                # router sets ctx.type from it, so the station can serve a wav as a wav rather than
                # announcing one mime for all of them and hoping the consumer sniffs. Neither
                # consumer does: a browser's <audio> is stricter than an <img>, and Liquidsoap
                # names the temp file it downloads to after the content type and picks its decoder
                # from the name.
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
                headers: {
                    cache-control?: string
                    etag?: string
                    content-disposition?: string # A file name to save it under, on the `share` copy
                }
            }
            # Documented rather than produced here: the conditional-GET middleware turns a fresh
            # 200 carrying an ETag into one. A bare status says exactly that, so the service is
            # not asked to return it.
            304:
            503: # The station has nothing that can make the `share` copy
        }
    }
}

# One blob in the segment store, by its own checksum.
#
# This exists for the JOIN. A padded break is several takes of speech with a soundboard hit between
# them, and the mixer is handed URLs rather than bytes -- so every part has to be fetchable from a
# sidecar container. A production's beats already are, because a beat is a segment with an id; a TAKE
# is not a segment and never will be, and neither is a pad.
#
# So this addresses the store the way the store addresses itself. It serves takes and pads through
# one operation rather than two because both are the same thing at this layer: bytes under a
# checksum. Which of them a caller wanted is a question the row answers, and no row is involved here.
#
# `security: none` for `/segments/{id}/audio`'s reason exactly -- the thing fetching it is a mixer in
# another container with no session -- and gated the same way: `signed.audio.middleware` takes a URL
# signed with the bridge secret, or a session holding the read floor, and nothing else.
#
# The extension is its own path segment rather than a suffix on the checksum, because the DSL binds
# one parameter per segment. It is needed at all because the store files bytes under `<checksum>.<ext>`
# and cannot find them from the hash alone.
operation /audio/{checksum}/{ext}: {
    params: {
        checksum: string(min=64, max=64)
        ext: string(min=1, max=8)
    }
    get: { # Audio out of the segment store, addressed by content rather than by row
        name: Get stored audio
        service: RenderService.getStoredAudio
        security: none
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
                headers: {
                    cache-control?: string
                    etag?: string
                }
            }
            # Content-addressed, so the bytes under a checksum are the same bytes forever and a
            # conditional GET can always be answered. Produced by the middleware, as above.
            304:
        }
    }
}

# How the station says a word.
#
# This was `render.pronunciations`, a `written => spoken` text setting, and it left the settings form
# for the reason the format clock did: an entry that arrives from somewhere carries the article it
# came from and the sentence that says so, it can be turned down in a way that has to outlive the
# next mining pass, and none of the three fit on a line with an arrow in the middle of it.
#
# Every mutation answers the WHOLE list rather than the row it touched, as the personas file does:
# accepting a proposal is one row moving between two sections of the same page, and a caller handed
# back only what it named is holding a list it has to refetch anyway.
operation /pronunciations: {
    get: { # The station's lexicon: what it says, what has been proposed to it, and what it has turned down
        name: List pronunciations
        service: RenderService.listPronunciations
        query: PronunciationQuery
        response: {
            200: {
                application/json: PronunciationList
            }
        }
    }
    post: { # Adds one the operator typed. It is said from the next render on
        name: Create pronunciation
        service: RenderService.createPronunciation
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PronunciationWrite
        }
        response: {
            201: {
                application/json: PronunciationList
            }
        }
    }
}

# One entry, heard. The written word spoken in one voice with exactly this entry applied, so an
# operator can judge a respelling before the station says it on air.
#
# The entry travels in the body rather than by id, because the cases worth hearing are the ones the
# lexicon does not say yet: a respelling still being typed, a proposal that has not been accepted,
# one that was turned down. `/voices/preview` cannot do it for that reason — it applies the ACTIVE
# lexicon, and handing it the spoken form as plain text sends it through every pass the lexicon's
# own forms are held out of, which is how `UN-guhr` became `U N-guhr`.
#
# Rendered into the samples store like every other preview, so it has no segment row and nothing
# here can air. `platform.manage` for `/voices/preview`'s reason: it can spend a synthesis.
operation /pronunciations/sample: {
    post: { # Speaks the written word as this entry says it, in one voice
        name: Sample pronunciation
        security: {
            policy: platform.manage
        }
        service: RenderService.samplePronunciation
        request: {
            application/json: PronunciationSampleRequest
        }
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
            }
        }
    }
}

operation /pronunciations/{id}: {
    params: {
        id: uuid
    }
    put: { # Rewrites one entry's words, whoever proposed it
        name: Update pronunciation
        service: RenderService.updatePronunciation
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PronunciationWrite
        }
        response: {
            200: {
                application/json: PronunciationList
            }
        }
    }
    delete: { # Removes an entry outright. Turning a PROPOSAL down is a state rather than a deletion, because a deleted one comes back on the next pass
        name: Delete pronunciation
        service: RenderService.deletePronunciation
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: PronunciationList
            }
        }
    }
}

operation /pronunciations/{id}/state: {
    params: {
        id: uuid
    }
    put: { # Accepts a proposal, turns one down, or takes an entry out of use without losing what it said
        name: Set pronunciation state
        service: RenderService.setPronunciationState
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PronunciationStateWrite
        }
        response: {
            200: {
                application/json: PronunciationList
            }
        }
    }
}

# The soundboard: the short sounds a presenter reaches for.
#
# Its own routes rather than a filter on `/segments`, because a pad is deliberately not a segment --
# a segment is one airable element and an air horn is not one, which is why `readyKinds` would
# otherwise offer "air horn" as a bookable clock band. See migration 0023.
#
# `media/pads/<board>/` is the LIBRARY rather than a delivery directory: the content store is
# rewritten from it by every boot scan, so it is the half that cannot be regenerated and the half an
# archive carries. Which is why the upload below writes a file into it rather than only storing the
# bytes -- a pad that existed only in the store would be missing from every export, silently.
#
# A pad still leaves by being REJECTED rather than removed, because the scan re-reads that directory
# and a deleted row would be back on the next pass. The one exception is a file the CONSOLE wrote,
# which it may also take away; see the delete below.
operation /pads: {
    get: { # Every sound the station holds, board by board
        name: List pads
        security: {
            policy: platform.view
        }
        service: RenderService.listPads
        response: {
            200: {
                application/json: PadList
            }
        }
    }

    post: { # Takes a sound in from the browser and puts it on a board. The file lands in the pad library on disk, so it survives a rebuild and an archive carries it
        name: Upload pad
        security: {
            policy: platform.manage
        }
        service: RenderService.uploadPad
        request: {
            # The parts are documentation: a multipart body reaches the service as the raw parser
            # and the SDK types it as `FormData`, so nothing validates this shape. It is here so the
            # generated client and the docs say what to send.
            multipart/form-data: PadUpload
        }
        response: {
            200: {
                application/json: PadList
            }
            400:
            409:
            413:
            415:
        }
    }
}

operation /pads/scan: {
    post: { # Takes whatever audio is sitting in the pad library directory onto its board. Safe to repeat: a file nobody has touched is seen and left alone
        name: Scan the pad library
        security: {
            policy: platform.manage
        }
        service: RenderService.scanPads
        response: {
            200: {
                application/json: PadScanResult
            }
        }
    }
}

operation /pads/fetch: {
    post: { # Fetches a sound from an address and puts it on a board. The operator names the address, so this is them choosing a file exactly as dropping one in the library is
        name: Fetch pad
        security: {
            policy: platform.manage
        }
        service: RenderService.fetchPad
        request: {
            application/json: PadFetch
        }
        response: {
            200: {
                application/json: PadList
            }
            400:
            409:
            413:
            415:
            502:
        }
    }
}

operation /pads/{id}: {
    params: {
        id: uuid
    }

    # Only for a file the CONSOLE wrote. A sound the operator dropped in the pad library themselves is
    # turned down instead -- the scan re-reads that directory, so a deleted row would be back on the
    # next pass, and deleting the file to stop that would be the station removing somebody else's file
    delete: { # Removes a sound the console put there, and the file it wrote for it
        name: Delete pad
        security: {
            policy: platform.manage
        }
        service: RenderService.deletePad
        response: {
            200: {
                application/json: PadList
            }
            404:
            409:
        }
    }
}

operation /pads/{id}/state: {
    params: {
        id: uuid
    }
    put: { # Turns a sound down, or puts one back. Answers the whole rack, since one pad changing state is one row moving between two sections of the same page
        name: Set pad state
        security: {
            policy: platform.manage
        }
        service: RenderService.setPadState
        request: {
            application/json: PadState
        }
        response: {
            200: {
                application/json: PadList
            }
        }
    }
}

operation /pads/{id}/use: {
    params: {
        id: uuid
    }
    put: { # Says where in a break a sound may land and when to reach for it. Answers the whole rack
        name: Set pad use
        security: {
            policy: platform.manage
        }
        service: RenderService.setPadUse
        request: {
            application/json: PadUse
        }
        response: {
            200: {
                application/json: PadList
            }
        }
    }
}

operation /pads/{id}/audio: {
    params: {
        id: uuid
    }
    get: { # The sound itself, so an operator can hear what they dropped in
        name: Get pad audio
        service: RenderService.getPadAudio
        response: {
            200: {
                audio/mpeg: binary
                audio/wav: binary
                audio/ogg: binary
                audio/flac: binary
                audio/mp4: binary
                headers: {
                    cache-control?: string
                    etag?: string
                }
            }
            304:
        }
    }
}

# The sets over the pad library: what a presenter is actually handed.
#
# Every mutation answers the WHOLE rack, as the pronunciations routes do and for their reason: one
# pad moving between two sets changes two rows of the same page, and a caller handed only what it
# named is holding a list it has to refetch anyway.
#
# There is no create-from-nothing shortcut on the directory side, deliberately: a scan makes the set
# named after a folder, and this is for the sets an operator builds ACROSS folders
operation /pads/sets: {
    post: { # Names a new set, or answers the one already under that key
        name: Create pad set
        security: {
            policy: platform.manage
        }
        service: RenderService.createPadSet
        request: {
            application/json: PadSetWrite
        }
        response: {
            200: {
                application/json: PadList
            }
        }
    }
}

operation /pads/sets/{id}: {
    params: {
        id: uuid
    }
    put: { # Renames a set. The KEY moves with it, so every persona naming the old one stops finding it
        name: Update pad set
        security: {
            policy: platform.manage
        }
        service: RenderService.updatePadSet
        request: {
            application/json: PadSetWrite
        }
        response: {
            200: {
                application/json: PadList
            }
        }
    }
    delete: { # Removes a set and its memberships, and no pads at all
        name: Delete pad set
        security: {
            policy: platform.manage
        }
        service: RenderService.deletePadSet
        response: {
            200: {
                application/json: PadList
            }
        }
    }
}

operation /pads/sets/{id}/pads: {
    params: {
        id: uuid
    }
    put: { # Puts a pad on a set or takes it off. Refused where the set already answers to that name, because a script writes a name
        name: Set pad membership
        security: {
            policy: platform.manage
        }
        service: RenderService.setPadMembership
        request: {
            application/json: PadSetMembership
        }
        response: {
            200: {
                application/json: PadList
            }
        }
    }
}
