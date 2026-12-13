import DeadairCore
import DeadairSdk
import Foundation

/// Where a `Message` becomes words, and the only place app copy is written.
///
/// Every string goes through `String(localized:)`, so the catalog can translate it and give the
/// counted ones their plural forms. The `switch` is exhaustive on purpose: a message added to
/// `DeadairCore` without words here is a compile error rather than an English fallback, which is
/// the rule `apps/android` keeps with its string resources.
extension Message {
    var words: String {
        switch self {
        case .text(let words): words

        case .warmingUp: String(localized: "Coming on air")
        case .offAir: String(localized: "Off air")
        case .cantReachStation: String(localized: "Can't reach the station")
        case .quietUntilSomeoneTunesIn: String(localized: "The station is quiet until somebody tunes in. Press play to put it on air.")
        case .comingOnAir: String(localized: "The station is taking the air. The first seconds are quiet.")
        case .showingLastSaid: String(localized: "Showing what it said last.")
        case .listeners(let count, let format): String(localized: "\(count) listening · \(format?.label ?? StreamFormat.automaticLabel)")
        case .fellBackToMp3(let wanted): String(localized: "This station does not publish \(wanted.label), so you are hearing MP3.")
        case .onTheMic(let host?): String(localized: "\(host) is on the mic")
        case .onTheMic(nil): String(localized: "The host is on the mic")
        case .withHost(let host): String(localized: "with \(host)")
        case .stopsIn(let span): String(localized: "Stops in \(span.words)")
        case .stopsAfterThisRecord: String(localized: "Stops after this record")
        case .chooseStationOnPhone: String(localized: "Choose a station in the app on your iPhone")

        case .answeredAs(let name): String(localized: "Found \(name).")
        case .notEncrypted: String(localized: "Not encrypted. Fine on your own network.")
        case .notAnAddress: String(localized: "That is not a web address.")
        case .unknownShape: String(localized: "A deadair station answered, in a shape this app does not know. It may need updating.")
        case .olderApi(let missing): String(localized: "A deadair station answered without \(missing). It may be running an older version.")
        case .notAStation: String(localized: "Something answered, and it is not a deadair station.")
        case .answeredStatus(let status): String(localized: "Something answered with HTTP \(status), and it is not a deadair station.")
        case .couldNotReach: String(localized: "Nothing answered. Check the address and your connection.")
        case .untrusted: String(localized: "It answered with a certificate this iPhone does not trust. Install and trust the station's certificate authority, or use its public address.")

        case .badCredentials: String(localized: "That email and password were not accepted.")
        case .couldNotReachToSignIn: String(localized: "Could not reach the station to sign in.")
        case .secondFactorUnsupported: String(localized: "This account's second factor is one this app cannot use, such as a passkey. Sign in from the console.")
        case .codeRefused: String(localized: "That code was not accepted.")
        case .emailedCodeRefused: String(localized: "That code was not accepted. Check the latest email, or send it again.")
        case .signInExpired: String(localized: "That sign-in expired. Enter your password again.")
        case .factorRefused: String(localized: "The station refused that authenticator. Start again.")
        case .couldNotSendCode: String(localized: "Could not send a code to your email. Try again.")
        case .codeNoMail: String(localized: "The station cannot send email, so it cannot send a code. Ask whoever runs it.")
        case .noRefreshToken: String(localized: "The station issued a session that cannot be renewed, so it was not kept.")
        case .resetNeedsEmail: String(localized: "Enter your email address first.")
        case .resetNotAnAddress: String(localized: "That is not an email address. Check what you typed.")
        case .resetTooMany: String(localized: "That address has been sent enough links for now. Try again in a few minutes.")
        case .resetNoMail: String(localized: "The station cannot send email, so it cannot send a link. Ask whoever runs it.")
        case .couldNotReachToReset: String(localized: "Could not reach the station to send a link.")

        case .onAir: String(localized: "On air")
        case .dueNow: String(localized: "Due now")
        case .upNext: String(localized: "Up next")
        case .afterThat: String(localized: "After that")
        case .untitled: String(localized: "Untitled")
        case .left(let span): String(localized: "\(span.words) left")
        case .startsIn(let span): String(localized: "in \(span.words)")
        case .sustainingFor(let span): String(localized: "The station is on its sustaining source for the next \(span.words).")
        case .noBlockDue: String(localized: "No block is due from here on, so the station stays on whatever it is set to sustain on.")
        case .blockHours(let hours):
            if let day = hours.day {
                String(localized: "\(day.shortName) \(hours.from.words)–\(hours.to.words)")
            } else {
                String(localized: "\(hours.from.words)–\(hours.to.words)")
            }

        case .aired(let label): label.words

        case .foldedHistory(let played, let passed):
            [
                played > 0 ? String(localized: "\(played) played earlier") : nil,
                passed > 0 ? String(localized: "\(passed) skipped") : nil,
            ]
            .compactMap { $0 }
            .joined(separator: ", ")
            .nonEmpty ?? String(localized: "Earlier in this broadcast")
        case .itemState(let state): state.words
        case .notWrittenYet: String(localized: "Not written yet")
        case .noAudioYet: String(localized: "No audio yet")
        case .willSkip: String(localized: "Will skip")
        case .stationsHost: String(localized: "The station's host")
        case .noHost: String(localized: "Nobody")
        case .move(.playNext): String(localized: "Play next")
        case .move(.up): String(localized: "Move up")
        case .move(.down): String(localized: "Move down")
        case .dropped(let title): String(localized: "Dropped “\(title)”.")
        case .putItBack: String(localized: "Put it back")

        case .recordNotFound: String(localized: "No record with that id is in the catalog.")
        case .albumNotFound: String(localized: "No album with that id is in the catalog.")
        case .artistNotFound: String(localized: "No artist with that id is in the catalog.")
        case .airedTimes(0): String(localized: "Never aired")
        case .airedTimes(let count): String(localized: "Aired \(count) times")
        case .trackCount(let count): String(localized: "\(count) tracks")
        case .albumCount(let count): String(localized: "\(count) albums")
        case .moreNotShown(let count): String(localized: "\(count) more not shown")
        case .field(let field): field.words
        case .provenance(let source): source.words

        case .outcome(.written): String(localized: "Written")
        case .outcome(.declined): String(localized: "Declined")
        case .outcome(.failed): String(localized: "Failed")
        case .outcome(.unknown): String(localized: "Unknown")
        case .writer("model"): String(localized: "Model")
        case .writer("deterministic"): String(localized: "Floor")
        case .writer(let other): other
        case .scriptFact(let label): label.words
        case .shareBreak: String(localized: "Share this break")
        case .shareGone: String(localized: "The station no longer has the audio for that break.")
        case .shareCannotCopy: String(localized: "The station can't make a copy to send right now.")
        case .shareCouldNotReach: String(localized: "Couldn't reach the station to get that break.")
        case .shareFailed: String(localized: "Couldn't get that break ready to send.")
        case .saveBreak: String(localized: "Save this break")
        case .breakSaved: String(localized: "Break saved.")

        case .silenceLabel(let cause): cause.label
        case .silenceTitle(let cause): cause.title
        case .schedulePutThisOn: String(localized: "The schedule put this on. It runs until the block ends.")
        case .betweenBlocks: String(localized: "Between blocks: nothing is scheduled, so the station is playing what it fills the gaps with.")
        case .youPutThisOn: String(localized: "You put this on. It holds until the next scheduled block begins.")
        case .scheduleTakesThisBack: String(localized: "The schedule takes this back at the next block.")
        case .heldUntilReleased: String(localized: "Held until you release it. The schedule will not take this back.")
        case .heldUntilAbout(let clock): String(localized: "Held until about \(clock.words).")
        case .lastSaid: String(localized: "Could not reach the station just now. This is the last it said.")
        case .lastSaidAt(let clock): String(localized: "Could not reach the station just now. Showing what it said at \(clock.words).")
        case .deskOnAir: String(localized: "On air")
        case .deskOffAir: String(localized: "Off air")
        // Nobody is its own sentence: "going out to 0" reads like a fault.
        case .goingOut(nil, 0): String(localized: "Going out, and nobody is listening")
        case .goingOut(let name?, 0): String(localized: "\(name), and nobody is listening")
        case .goingOut(nil, let listeners): String(localized: "Going out to \(listeners)")
        case .goingOut(let name?, let listeners): String(localized: "\(name), going out to \(listeners)")
        case .timeLeft(let artists, let left): String(localized: "\(artists) · \(left) left")

        case .askedFor(let brief): String(localized: "Asked for: \(brief)")
        case .eraOutOfRange: String(localized: "Between \(PlanUiState.eraYears.lowerBound) and \(PlanUiState.eraYears.upperBound)")
        case .eraBackwards: String(localized: "Earlier than the start")
        case .chartPeak(let peak): String(localized: "peak \(peak)")
        case .chartWeeks(let weeks): String(localized: "\(weeks) weeks")
        case .chartOrder(.countdown): String(localized: "Countdown, ending on number one")
        case .chartOrder(.ranked): String(localized: "Number one first")
        case .chartOrder(.unordered): String(localized: "No fixed order")
        case .chartOrder(.unknown): String(localized: "Unknown")
        case .airConfirm(let what): String(localized: "Air \(what) to everyone?")
        case .playlistUnavailable: String(localized: "This playlist is unavailable.")
        case .added(let title): String(localized: "Added “\(title)”.")
        case .searchNotShown(let count): String(localized: "\(count) more matches. Type more of the title to narrow them.")
        case .chartUnavailable: String(localized: "This chart is unavailable.")

        case .requestWaiting(let title): String(localized: "“\(title)” is in. The station’s operator will look at it.")
        case .requestOnItsWay(let title): String(localized: "“\(title)” is on its way.")
        case .requestTaken(let title): String(localized: "“\(title)” is in.")
        case .requestRefused(let reason): reason ?? String(localized: "The station turned that one down.")
        case .requestRecordGone: String(localized: "The station cannot play that record any more.")
        case .requestCannotInsist: String(localized: "That one cannot be asked for again.")
        case .requestFor(let name): String(localized: "For \(name)")
        case .requestState(let status): status.words

        case .operatorNotice(let notice): notice.words
        }
    }
}

extension SilenceCause {
    /// Two words beside the lamp.
    var label: String {
        switch self {
        case .airing: String(localized: "On air")
        case .transportStalled: String(localized: "Transport stalled")
        case .controlDenied: String(localized: "Stream refusing us")
        case .streamUnreachable: String(localized: "Stream unreachable")
        case .configNotAdopted: String(localized: "Config not adopted")
        case .stoodDown: String(localized: "Off air")
        case .noProgramme: String(localized: "Nothing to air")
        case .warmingUp: String(localized: "Warming up")
        case .waitingOnAudio: String(localized: "Records not here")
        case .noAudience: String(localized: "Ready")
        case .notDriving: String(localized: "Not driving")
        case .starved: String(localized: "Off the running order")
        case .unknown: String(localized: "Not known to this app")
        }
    }

    /// The sentence the panel opens on.
    var title: String {
        switch self {
        case .airing: String(localized: "On air")
        case .transportStalled: String(localized: "The transport loop has stopped")
        case .controlDenied: String(localized: "The stream is refusing the bridge secret")
        case .streamUnreachable: String(localized: "The stream is not reachable")
        case .configNotAdopted: String(localized: "A container is running config that was replaced")
        case .stoodDown: String(localized: "The station was stood down")
        case .noProgramme: String(localized: "There is nothing left to air")
        case .warmingUp: String(localized: "The station is fetching its first records")
        case .waitingOnAudio: String(localized: "The records are not here, and nothing is fetching them")
        case .noAudience: String(localized: "Waiting for a listener")
        case .notDriving: String(localized: "The mount is not being held")
        case .starved: String(localized: "The mount is airing the local bed")
        case .unknown: String(localized: "The station gave a reason this version of the app does not know")
        }
    }
}

extension ScriptFactLabel {
    var words: String {
        switch self {
        case .kind: String(localized: "Kind")
        case .host: String(localized: "Host")
        case .model: String(localized: "Model")
        case .from: String(localized: "From")
        case .took: String(localized: "Took")
        case .tokens: String(localized: "Tokens")
        case .after: String(localized: "After")
        case .before: String(localized: "Before")
        case .note: String(localized: "Note")
        }
    }
}

extension EnrichmentField {
    var words: String {
        switch self {
        case .released: String(localized: "Providers say released")
        case .label: String(localized: "Label")
        case .bpm: String(localized: "BPM")
        case .key: String(localized: "Key")
        case .isrc: String(localized: "ISRC")
        }
    }
}

extension Provenance {
    /// "musicbrainz · 3 May 2026", and "· due again" when the station will ask it again.
    var words: String {
        let date = fetchedAt.formatted(date: .abbreviated, time: .omitted)
        let state = switch self.state {
        case .found: date
        case .nothingFound: String(localized: "nothing found")
        case .couldNotAsk: String(localized: "could not ask")
        case .couldNotReask: String(localized: "\(date), could not re-ask")
        }
        let line = String(localized: "\(provider) · \(state)")
        return stale ? String(localized: "\(line) · due again") : line
    }
}

extension StationItemState {
    var words: String {
        switch self {
        case .planned: String(localized: "Planned")
        case .handed: String(localized: "Handed over")
        case .airing: String(localized: "On air")
        case .played: String(localized: "Played")
        case .skipped: String(localized: "Skipped")
        case .unavailable: String(localized: "Unavailable")
        case .removed: String(localized: "Removed")
        case .unknown: String(localized: "Unknown")
        }
    }
}

extension String {
    /// Itself, or `nil` when there is nothing in it.
    var nonEmpty: String? { isEmpty ? nil : self }
}

extension Notice {
    var words: String {
        switch self {
        case .noLongerOperator: String(localized: "The station no longer treats this account as its operator.")
        case .stepUpNeeded: String(localized: "The station wants your authenticator code again before that. Do it on the console.")
        case .alreadyFinished: String(localized: "Nothing was skipped: that record had already finished.")
        case .nothingToResume: String(localized: "Nothing to resume: the station has not been put on air yet.")
        case .playlistEmpty: String(localized: "That playlist has nothing the station can play.")
        case .hostGone: String(localized: "That persona is no longer on the station.")
        case .recordGone: String(localized: "The station no longer has that record.")
        case .recordRefused: String(localized: "The station will not play that record now.")
        case .breakAsked(.news): String(localized: "The news is on its way. It goes out once it has been written.")
        case .breakAsked(.weather): String(localized: "The weather is on its way. It goes out once it has been written.")
        case .breakAsked(.talkbreak): String(localized: "The host will have a word once it has been written.")
        case .breakAsked: String(localized: "The station will say it once it has been written.")
        // The reason is the station's words, as `Message.text` is: a clause in its own language, quoted rather than translated.
        case .breakDeclined(let reason?): String(localized: "The station declined: \(reason).")
        case .breakDeclined(nil): String(localized: "The station declined to say anything just now.")
        case .couldNotReach: String(localized: "Could not reach the station to do that.")
        case .failed(let status): String(localized: "The station refused that (\(status)).")
        }
    }
}

extension Span {
    /// A length as it is said: "45 min", "1 h 30 min", "a day", "6 days".
    var words: String {
        switch self {
        case .ending: String(localized: "ending")
        case .minutes(let minutes): String(localized: "\(minutes) min")
        case .hours(let hours, minutes: 0): String(localized: "\(hours) h")
        case .hours(let hours, let minutes): String(localized: "\(hours) h \(minutes) min")
        case .aDay: String(localized: "a day")
        case .days(let days): String(localized: "\(days) days")
        }
    }
}

extension Clock {
    /// The time in the form this phone is set to, twelve-hour or twenty-four.
    var words: String {
        var parts = DateComponents()
        parts.hour = hour
        parts.minute = minute
        guard let date = Calendar.current.date(from: parts) else { return "\(hour):\(minute)" }
        return date.formatted(date: .omitted, time: .shortened)
    }
}

extension Weekday {
    /// "Mon", in the phone's language.
    var shortName: String { Calendar.current.shortWeekdaySymbols[rawValue - 1] }
}

extension AiredLabel {
    var words: String {
        switch self {
        case .today(let clock): clock.words
        case .yesterday(let clock): String(localized: "Yesterday \(clock.words)")
        case .weekday(let day, let clock): String(localized: "\(day.shortName) \(clock.words)")
        case .onDate(let year, let month, let day):
            Calendar.current.date(from: DateComponents(year: year, month: month, day: day))?.formatted(date: .abbreviated, time: .omitted) ?? ""
        }
    }
}

extension ListeningState {
    /// What the play button's neighbour says about the player.
    var words: String? {
        switch self {
        case .stopped, .playing: nil
        case .warmingUp: String(localized: "Coming on air")
        case .reconnecting: String(localized: "Reconnecting")
        case .unreachable: String(localized: "Can't reach the stream")
        }
    }
}

extension StreamFormat {
    /// The name of the choice that is no format in particular; see `chooseMount`.
    static var automaticLabel: String { String(localized: "Automatic") }

    /// What Automatic is for, under its name in Settings.
    static var automaticPurpose: String {
        String(localized: "HLS where the station has it, so moving between wifi and mobile data does not cut out. MP3 otherwise")
    }

    /// What each format is for, under its name in Settings.
    var purpose: String {
        switch self {
        case .mp3: String(localized: "Always available")
        case .hls: String(localized: "Survives moving between wifi and mobile data")
        case .aac: String(localized: "Smaller than MP3 at the same quality")
        case .opus: String(localized: "Smallest of all, and the newest")
        case .flac: String(localized: "Lossless. Uses the most data")
        }
    }
}

extension RequestStatus {
    /// Where one of the listener's requests has got to, in a couple of words.
    var words: String {
        switch self {
        case .waiting: String(localized: "Waiting for the operator")
        case .pending: String(localized: "On its way")
        case .queued: String(localized: "Coming up")
        case .aired: String(localized: "Played")
        case .declined: String(localized: "Turned down")
        case .expired: String(localized: "Not played")
        case .unknown: String(localized: "Unknown")
        }
    }
}
