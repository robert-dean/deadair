options {
    keys: {
        area: playout
    }
    services: {
        PlayoutService: "#src/modules/playout/playout.service.js"
    }
}

# ── The console's transport ────────────────────────────────────────────────────────────
#
# Reading the transport is `platform.view`, driving it is `platform.manage`: seeing what
# is on air is what a listener's console shows, while loading a running order or cutting a
# track is an operator action that every listener hears.

operation /playout/status: {
    get: { # What the station is playing and what is queued behind it. The console polls this
        name: Get playout status
        service: PlayoutService.getStatus
        security: {
            policy: platform.view
        }
        mcp: {
            description: "What the station is playing and the records queued behind it, in running order. Use this when asked what is coming up; get_now_playing is enough for what is on air."
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/playlist: {
    post: { # Loads a plugin playlist into the running order and starts handing it to the player. Replaces whatever was queued; what is on air finishes rather than being cut off
        name: Play a playlist
        service: PlayoutService.playPlaylist
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PlayoutPlaylistInput
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/station-playlist: {
    post: { # Loads a playlist the station owns into the running order and starts handing it to the player. The same replacement a plugin playlist makes, from records the library already holds
        name: Play a station playlist
        service: PlayoutService.playStationPlaylist
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PlayoutStationPlaylistInput
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/album: {
    post: { # Plays an album the library holds, whole and in the order it was made: by disc, then by track. A feature, so no breaks and no blends between its records, and what is on air finishes rather than being cut off. It stops at the end of the album, or when the schedule's next block starts
        name: Play an album
        service: PlayoutService.playAlbum
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PlayoutAlbumInput
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/chart: {
    post: { # Builds the running order from a published chart and starts handing it to the player. The same replacement a playlist makes, from a document somebody else ranked
        name: Play a chart
        service: PlayoutService.playChart
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PlayoutChartInput
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/skip: {
    post: { # Ends the item on air so the next one starts immediately. The station owns the decoder, so this lands at once rather than waiting out audio already committed to a player
        name: Skip the current item
        mcp: {
            description: "Cuts what is on air now for every listener and starts the next item at once. It cannot be undone, so confirm with the person first unless they asked for it in so many words."
        }
        service: PlayoutService.skip
        query: PlayoutSkipQuery
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
            # Refused rather than aimed elsewhere: the item the caller named has already left the
            # air, so nothing was cut. Also answered when the stream did not take the skip.
            409:
        }
    }
}

operation /playout/start: {
    post: { # Puts the station back on air with the running order it already has, picking it up where Stop left it. Distinct from putting a playlist on air, which builds a new broadcast and throws away what was there. Refused when there is nothing left to resume
        name: Start playout
        service: PlayoutService.start
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

operation /playout/stop: {
    post: { # Stands the station down: stops what is on air at once and hands the mount back. The running order is LEFT as it is, so `/playout/start` can pick it up where this stopped it. deadair holds the mount on a lease it renews while it has something to play, so stopping goes quiet rather than falling through to a bed nobody programmed
        name: Stop playout
        mcp: {
            confirm: true
            list: false
        }
        service: PlayoutService.stop
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
        }
    }
}

# ── The live input ─────────────────────────────────────────────────────────────────────
#
# A presenter's encoder takes the air from the station on the live input. Arming it and reading
# its password are operator actions: an armed input is one anybody holding the password can put
# on the air.

operation /playout/live/arm: {
    post: { # Arms the live input. From here, real signal from an encoder connected to it starts a short countdown, and then the presenter is on the air above the station's own programme. Arming an input that is already armed or on the air only replaces the title
        name: Arm the live input
        service: PlayoutService.armLive
        security: {
            policy: platform.manage
        }
        request: {
            application/json: PlayoutLiveArmInput
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
            # The audio chain did not take the arm, so nothing is waiting for an encoder.
            409:
        }
    }
}

operation /playout/live/disarm: {
    post: { # Disarms the live input. A presenter on the air is handed back to the station at once
        name: Disarm the live input
        mcp: {
            confirm: true
            list: false
        }
        service: PlayoutService.disarmLive
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: PlayoutStatus
            }
            # The audio chain did not take the disarm, so the input may still be armed or on the air.
            409:
        }
    }
}

operation /playout/live/connection: {
    get: { # What an encoder needs to connect to the live input: the port, the mount, the user and the password
        name: Get the live input connection
        # The answer carries the input's password, which a model's transcript is no place for.
        mcp: exclude
        service: PlayoutService.liveConnection
        # The input's password is in the answer, so reading it is as privileged as arming it.
        security: {
            policy: platform.manage
        }
        response: {
            200: {
                application/json: LiveConnection
            }
        }
    }
}

# ── The station's own copy of a record ─────────────────────────────────────────────────

# Where the player fetches a record the station has cached. NOT under `/playout/bridge/`, because
# Liquidsoap fetches this with no headers from us, exactly as it fetches `/segments/{id}/audio`,
# and a header is what the bridge gate reads. Gated the way that route is instead: the URL the
# resolver hands the player carries a token cut over the path with the same bridge secret, and
# `signed.audio.middleware` admits that or a session holding the read floor. It used to be open on
# the argument that the mount broadcasts the same audio anyway; it does not -- the mount is a mixed,
# ducked broadcast and this is the full-length file, fetched from the provider through the
# operator's own credentials on a miss. See the note on `/segments/{id}/audio` in `render.ck`.
#
# It does NOT check `playout.trackCache`. A URL already handed to the player for an item about
# to air has to keep working, and refusing to serve a file that exists would turn a settings
# toggle into a gap on the mount. The switch decides which URL is handed out, which is the
# resolver's job and not this route's.
#
# `internal`, unlike the segment audio route: nothing in the console plays a record back, so
# there is no reason for this to reach the SDK.
operation(internal) /playout/audio/{sourceId}: {
    params: {
        sourceId: uuid
    }
    get: { # The station's own copy of one record, by the provider binding it was cached for
        name: Get cached track audio
        service: PlayoutService.getTrackAudio
        security: none
        response: {
            200: {
                # Every format the track store holds. The service returns `contentType` and the
                # router sets ctx.type from it, because Liquidsoap names the temp file it
                # downloads to after the content type and picks its decoder from that name — so
                # announcing one mime for all of them fails as silence rather than as an error.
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
            # Documented rather than produced here: the conditional-GET middleware turns a fresh
            # 200 carrying an ETag into one. A bare status says exactly that, so the service is
            # not asked to return it.
            304:
        }
    }
}

# ── The stream container's half: the bridge ────────────────────────────────────────────
#
# Everything under `/playout/bridge/` is called by a process in the stream container rather
# than by a person, and the PREFIX is the gate. `bridge.secret.middleware` checks the shared
# secret on any path beginning with it, answering 404 while the secret is unseeded and 401
# when it does not match — so a route added here is gated by living here, and there is no
# per-handler call anyone can forget. Do not put an operation under this prefix that is not
# part of the bridge, and do not add a bridge route anywhere else.
#
# `security: none` on each is correct and is not an absence. ContractKit's policies evaluate
# against an actor resolved from a session; Liquidsoap and Icecast have neither and present a
# bare secret in a header, which no policy can read. Omitting the block would be the actual
# mistake: it generates `requirePolicy()`, which gates on a session these callers cannot have.
#
# There is no `headers:` block either, for the same reason there is no per-handler check: the
# middleware has already rejected a missing, empty or wrong secret before any of this runs, so
# declaring the header again would only give the services a parameter they must not act on.
#
# `internal` keeps them out of the SDK. It is a generation flag, not a security property —
# these routes are live on the wire like any other.

# Liquidsoap's air confirmation. The secret is the same one the app presents when pushing to
# Liquidsoap's own /control/* endpoints, materialized into radio.env by the stream module.
operation(internal) /playout/bridge/aired: {
    post: { # Confirms which rundown item actually started playing. An item is pushed, and downloaded, one item AHEAD of air, so this notify is the only thing that knows what the listener is hearing the moment it changes
        name: Confirm aired item
        service: PlayoutService.confirmAired
        security: none
        query: PlayoutAiredQuery
        response: {
            204:
        }
    }
}

# Liquidsoap reporting that its playout queue stopped producing while deadair still held the
# mount, and that it started again. Pushed rather than polled because the app's reconcile runs
# every two seconds, so a gap shorter than that is invisible to it entirely and one starting
# just after a tick is seen two seconds late — and a gap is the only symptom of a running order
# the station cannot actually play.
#
# NB: this is the one bridge route with a side effect beyond bookkeeping (it brings the
# reconcile forward), which is a second reason the gate on this prefix cannot be optional.
operation(internal) /playout/bridge/starve: {
    post: { # Reports that the running order stopped producing audio, or started again. The mount has fallen through to the local bed in between, so nothing deadair programmed is being heard
        name: Note a starved running order
        service: PlayoutService.noteStarve
        security: none
        query: PlayoutStarveQuery
        response: {
            204:
        }
    }
}
