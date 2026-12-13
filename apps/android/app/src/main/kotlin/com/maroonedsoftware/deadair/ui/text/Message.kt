package com.maroonedsoftware.deadair.ui.text

import com.maroonedsoftware.deadair.auth.Notice
import com.maroonedsoftware.deadair.sdk.models.PlayoutChartInputChartOrder
import com.maroonedsoftware.deadair.sdk.models.RequestStatus
import com.maroonedsoftware.deadair.sdk.models.ScriptOutcome
import com.maroonedsoftware.deadair.sdk.models.SilenceCause
import com.maroonedsoftware.deadair.sdk.models.StationItemState
import com.maroonedsoftware.deadair.sdk.models.StationMode
import com.maroonedsoftware.deadair.sdk.models.StationOnEnd
import com.maroonedsoftware.deadair.ui.catalog.EnrichmentField
import com.maroonedsoftware.deadair.station.StreamFormat
import java.time.DayOfWeek
import java.time.LocalDate

/**
 * A thing the app says, before it is said in any language.
 *
 * The pure state classes — what the now-playing line reads, what the address field says back,
 * what a block is called — are kept free of `android.*` so their copy can be decided by a function
 * a JVM test can call. That was right, and it also meant every word lived in Kotlin and none in
 * the string resources, so the app could not be translated without breaking the tests that guard it.
 *
 * This is the seam that keeps both. State returns a `Message`, which names WHAT is being said and
 * carries whatever it depends on; the tests assert on that value; and the resolver at the Compose
 * edge turns it into words through `stringResource`, where the plurals and the locale live. A
 * message the resolver does not know is a compile error, because its `when` is exhaustive — which
 * is what makes adding one without a string impossible rather than merely wrong.
 *
 * `Text` is the one member that carries words rather than naming them, and it is for words the
 * STATION sent: a title, a credit, a block's label. App copy never goes through it.
 */
sealed interface Message {
    /** Words the station sent, shown as they came. Never app copy. */
    data class Text(val value: String) : Message

    // ── Now playing ──────────────────────────────────────────────────────────────────────
    data object WarmingUp : Message

    data object OffAir : Message

    data object CantReachStation : Message

    data object QuietUntilSomeoneTunesIn : Message

    data object ComingOnAir : Message

    data object ShowingLastSaid : Message

    /** "N listening · MP3", with the count spelled the way the language counts. */
    data class Listeners(val count: Long, val format: StreamFormat?) : Message

    /**
     * The title while the station talks between records: "Cass is on the mic". `host` is the name
     * the station sent, and absent when it named nobody, which has its own sentence rather than a
     * blank where the name would go.
     */
    data class OnTheMic(val host: String?) : Message

    /** The line above the record: "Late Static · with Cass". Both halves are the station's words. */

    /** The same line when the show has no name to give: "with Cass". */
    data class WithHost(val host: String) : Message

    /** The sleep timer's countdown: "Stops in 14 min". Never less than a minute. */
    data class StopsIn(val span: Span) : Message

    data object StopsAfterThisRecord : Message

    // ── The address field ─────────────────────────────────────────────────────────────────
    data class AnsweredAs(val name: String) : Message

    data object NotEncrypted : Message

    data object NotAnAddress : Message

    /** A scanned code that names no station: a Wi-Fi code, a menu, somebody else's link. */
    data object NotAStationCode : Message

    /** The scanner could not start, almost always because Play services has not fetched it yet. */
    data object ScannerUnavailable : Message

    data object UnknownShape : Message

    data class OlderApi(val missing: String) : Message

    data object NotAStation : Message

    data class AnsweredStatus(val status: Int) : Message

    data object CouldNotReach : Message

    data object Untrusted : Message

    // ── The account ───────────────────────────────────────────────────────────────────────
    data object BadCredentials : Message

    data object CouldNotReachToSignIn : Message

    data object SecondFactorUnsupported : Message

    data object CodeRefused : Message

    data object EmailedCodeRefused : Message

    data object SignInExpired : Message

    data object FactorRefused : Message

    data object CouldNotSendCode : Message

    data object CodeNoMail : Message

    data object PasskeyNotOffered : Message

    data object CouldNotStartPasskey : Message

    data object NoPasskeyOnPhone : Message

    data object PasskeyFailed : Message

    data object PasskeyRefused : Message

    data object NoRefreshToken : Message

    data object ResetNeedsEmail : Message

    data object ResetNotAnAddress : Message

    data object ResetTooMany : Message

    data object ResetNoMail : Message

    data object CouldNotReachToReset : Message

    // ── The schedule ──────────────────────────────────────────────────────────────────────
    data object OnAir : Message

    data object DueNow : Message

    data object UpNext : Message

    data object AfterThat : Message

    data object Untitled : Message

    data class Left(val span: Span) : Message

    data class In(val span: Span) : Message

    data class SustainingFor(val span: Span) : Message

    data object NoBlockDue : Message

    /** A block's hours, with the weekday when it is not the station's own today. */
    data class BlockHours(val from: Clock, val to: Clock, val day: DayOfWeek?) : Message

    // ── History ───────────────────────────────────────────────────────────────────────────
    data class Aired(val label: AiredLabel) : Message

    // ── The transport ─────────────────────────────────────────────────────────────────────
    /** Two words per gate, for the lamp's caption. The station supplies the sentence. */
    data class SilenceLabel(val cause: SilenceCause) : Message

    /** A heading per gate, for the panel. */
    data class SilenceTitle(val cause: SilenceCause) : Message

    // ── The operator's transport ──────────────────────────────────────────────────────────
    data object SchedulePutThisOn : Message

    data object BetweenBlocks : Message

    data object YouPutThisOn : Message

    data object ScheduleTakesThisBack : Message

    data object HeldUntilReleased : Message

    data class HeldUntilAbout(val clock: Clock) : Message

    /** The desk's heading, from the station's own verdict on whether anything can be heard. */
    data object DeskOnAir : Message

    data object DeskOffAir : Message

    /** Under On air: what is going out, by the broadcast's name when it has one, and to how many. */
    data class GoingOut(val name: String?, val listeners: Long) : Message

    /** The record on air, with what is left of it. `left` is a playhead reading ("2:33"), not words. */
    data class TimeLeft(val artists: String, val left: String) : Message

    /** What an action came back with, for a snackbar. */
    data class OperatorNotice(val notice: Notice) : Message

    // ── The running order ─────────────────────────────────────────────────────────────────
    /** "3 played earlier, 1 skipped", each clause only when there is one; neither is "Earlier in this broadcast". */
    data class FoldedHistory(val played: Int, val passed: Int) : Message

    /** Where a spent item got to, in the console's words. */
    data class ItemState(val state: StationItemState) : Message

    data object NotWrittenYet : Message

    data object NoAudioYet : Message

    data object WillSkip : Message

    // ── A record's page ───────────────────────────────────────────────────────────────────
    /** The label on one of the enrichment scalars. */
    data class Field(val field: EnrichmentField) : Message

    /** Who said it and when: "musicbrainz · 3 May · due again". */
    data class Provenance(val source: com.maroonedsoftware.deadair.ui.catalog.Provenance) : Message

    // ── Airing a chart ────────────────────────────────────────────────────────────────────
    data class ChartOrder(val order: PlayoutChartInputChartOrder) : Message

    // ── What it said ──────────────────────────────────────────────────────────────────────
    data class Outcome(val outcome: ScriptOutcome) : Message

    /** Who wrote a break, by the writer's own name. The two the station ships are named; any other is shown as it comes. */
    data class Writer(val writer: String) : Message

    data object FactKind : Message

    data object FactHost : Message

    data object FactModel : Message

    data object FactFrom : Message

    data object FactTook : Message

    data object FactTokens : Message

    data object FactAfter : Message

    data object FactBefore : Message

    data object FactNote : Message

    /** The share button on a row, for TalkBack. */
    data object ShareBreak : Message

    /** The save button on a row, for TalkBack. */
    data object SaveBreak : Message

    /** The copy reached the place the person picked in the save dialog. */
    data object BreakSaved : Message

    /** The copy was fetched but could not be written where the person picked. */
    data object SaveFailed : Message

    /** The copy button on a row, for TalkBack, before and after it has copied. */
    data object CopyWhatItSaid : Message

    data object CopiedWhatItSaid : Message

    /** The share sheet's title. */
    data object SendThisBreak : Message

    /** The station has no audio for that break any more. */
    data object ShareGone : Message

    /** The station has nothing that can make a copy small enough to send. */
    data object ShareCannotCopy : Message

    data object ShareCouldNotReach : Message

    data object ShareFailed : Message

    // ── The broadcast ─────────────────────────────────────────────────────────────────────
    /** The broadcast named nobody and the station's own host has not been read yet, so there is no name to give. */
    data object StationsHost : Message

    /** The broadcast named nobody and the station has nobody on air either. */
    data object NoHost : Message

    /** What the operator asked this broadcast to play, in their own words. */
    data class AskedFor(val brief: String) : Message

    // ── Planning the station ──────────────────────────────────────────────────────────────
    /** How the station picks the records for a broadcast. */
    data class Mode(val mode: StationMode) : Message

    /** What happens when the running order runs out. */
    data class OnEnd(val onEnd: StationOnEnd) : Message

    data object EraOutOfRange : Message

    data object EraBackwards : Message

    // ── Requests ──────────────────────────────────────────────────────────────────────────
    /** A request is in, and an operator decides on it before it goes anywhere. */
    data class RequestWaiting(val title: String) : Message

    /** A request is in and the station is finding it a place. */
    data class RequestOnItsWay(val title: String) : Message

    /** A request is in, with a status a newer station sends that this build cannot read. */
    data class RequestTaken(val title: String) : Message

    /** The station turned a request down. `reason` is the station's own sentence, and absent for a plain no. */
    data class RequestRefused(val reason: String?) : Message

    /** Who a request is dedicated to, in the listener's own words. */
    data class RequestFor(val name: String) : Message

    /** Where one of the listener's requests has got to. */
    data class RequestState(val status: RequestStatus) : Message

    // ── A stale reading ───────────────────────────────────────────────────────────────────
    data object LastSaid : Message

    data class LastSaidAt(val clock: Clock) : Message
}

/**
 * A length of time as somebody would say it.
 *
 * The unit gets coarser as the number gets bigger, which is the point: a block that runs once a
 * week is genuinely six days off, and "161 h" is a true answer nobody can read.
 */
sealed interface Span {
    data object Ending : Span

    data class Minutes(val minutes: Long) : Span

    data class Hours(val hours: Long, val minutes: Long) : Span

    data object ADay : Span

    data class Days(val days: Long) : Span
}

/** A time of day, before it is written in the twelve-hour or twenty-four-hour form the phone prefers. */
data class Clock(val hour: Int, val minute: Int)

/** When a record aired, in the form that identifies it best from where the reader is standing. */
sealed interface AiredLabel {
    data class Today(val clock: Clock) : AiredLabel

    data class Yesterday(val clock: Clock) : AiredLabel

    data class Weekday(val day: DayOfWeek, val clock: Clock) : AiredLabel

    data class OnDate(val date: LocalDate) : AiredLabel
}
