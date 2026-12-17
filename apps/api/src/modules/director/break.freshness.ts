import type { Freshness } from '#modules/shared/freshness.js';
import type { BreakWriteRequest } from './break.writer.js';

/**
 * Whether each thing a break can be written FROM survives the gap between the writing and the slot.
 *
 * ## Why this is a type and not a paragraph
 *
 * `break.claims.ts` is a guard, and a guard is a claim about the code that existed when it was
 * written. Weather is the proof: it shipped as a whole capability — a plugin, a source, a floor
 * writer, a model writer, a tool — months after that file, and inherited none of it. Every
 * individual piece of the weather path is careful. `WeatherService` refuses a reading with no
 * `observedAt`, `inventedFigure` refuses any figure the reading did not carry, `WeatherSource`
 * distinguishes three ways of having nothing. What nobody asked was whether the thing it says stops
 * being true before anybody hears it, and **nothing in the tree failed when nobody asked**: not a
 * type, not a test, not a lint. The omission was invisible for as long as nobody happened to look.
 *
 * So the question is asked here, by the compiler, of every substrate at once. {@link SUBSTRATE_FRESHNESS}
 * is a mapped type over `keyof Required<BreakWriteRequest>`, so **adding a field to that interface
 * fails `tsc` until somebody declares what happens to it between the write and the air** — which is
 * exactly the event that happened here and produced nothing. The same shape as
 * `packages/plugin-sdk/src/boundary.json.safe.ts`, for the same reason, and it lives in `src/` for
 * that file's reason too: the build tsconfig type-checks only `src/`, so an assertion in `tests/`
 * would never run.
 *
 * ## `perishable` is the honest answer and is meant to be used
 *
 * The value that matters most is the one admitting there is no guard. A vocabulary offering only
 * guards would push somebody toward the nearest plausible one, which is how a table like this
 * becomes a lie; naming the absence keeps it a record. Every `perishable` entry carries a comment
 * saying why that is tolerable today and what would stop making it so.
 *
 * Nothing reads this at runtime. It is a declaration, and the array of names is the whole cost.
 *
 * The vocabulary itself is in `modules/shared/freshness.ts`, because `StationTool.freshness` answers
 * the same question about a fact that reaches a script through the model's tool loop rather than
 * through a field, and the module edge runs director ← llm.
 */

/**
 * Every field of {@link BreakWriteRequest}, and what keeps it true until the break airs.
 *
 * A missing key is a `tsc` error, which is the whole mechanism. A key whose verdict is wrong is
 * still a bug, and the comments are where that is arguable.
 */
export const SUBSTRATE_FRESHNESS: { [TField in keyof Required<BreakWriteRequest>]: Freshness } = {
    // Which writer takes this. Never spoken.
    kind: 'not-spoken',

    // What the model said a moment ago and why the station refused it. Never spoken: it reaches the
    // model as an instruction to say the break again, and the answer it produces is judged from
    // scratch by the same guard that refused the first one. It also cannot go stale in the sense
    // this table is about, because it is built and consumed inside one `write` call — the registry
    // sets it on the second ask and nothing carries it further.
    retry: 'not-spoken',

    // The record just finished. A record that played stays played: a station cannot un-play one, and
    // `neighboursOf` re-reads the order at write time so the walk skips anything already skipped.
    previous: 'timeless',
    // The record coming up, which is the original claim and the reason the whole mechanism exists.
    next: 'claims-item',
    // How long the next record's intro runs. Never spoken: it shapes how LONG the link is and nothing
    // it says. Stale costs nothing either, because whether the link goes over the intro is decided
    // again at hand-over, against the record that is actually next and the clip's real length.
    talkUp: 'not-spoken',
    // How long the record just finished runs on after its singing. Never spoken, for `talkUp`'s
    // reason: it shapes how long the link is, and whether it goes over that ending is decided again
    // at hand-over.
    talkOut: 'not-spoken',
    // The lyric lines of the records either side. Never spoken: read only by the guard, to refuse a
    // script that quotes one.
    lyricLines: 'not-spoken',

    // The station's own name. It changes when an operator changes it, which is not a gap this is
    // about, and a break saying the old one for one boundary is not a fact about the world.
    station: 'timeless',

    // Who the station is, and everything that hangs off the sheet. All of it is invented material
    // about a character; none of it is a statement about the world that the world can falsify.
    // A recast mid-window is handled by `recast`, which un-writes the break outright.
    persona: 'timeless',
    // For the persona's reason: it is a fact about the broadcast, and a break written on a guest's
    // night that is still unheard when the night ends is retracted or recast with the broadcast.
    sittingInFor: 'timeless',
    // The same: who is presenting is a fact about the broadcast.
    coPresenters: 'timeless',
    notebook: 'timeless',
    // Never spoken: which notes the notebook above holds, by id, for the attempt's history row.
    notebookIds: 'not-spoken',
    story: 'timeless',
    preoccupation: 'timeless',
    // The operator's talk direction, read against `airs_at` rather than now, so a direction that ends
    // before the break airs is never heard and one that holds then is. A direction SET or CLEARED
    // between the writing and the air is not chased: it is a lean on the subject rather than a claim,
    // so a break written without it says nothing untrue, and "write it again" is there for one that
    // must change. What would put this row in question is a kind that states the direction as fact.
    direction: 'fetched-for-air',
    occasionalQuirk: 'timeless',

    // What the engine can perform and what is on the rack. Both are read at write time and both are
    // re-resolved on the way to air — `RenderSegmentJob` drops a reaction the engine cannot do, and
    // `hits` drops a pad the board no longer holds — so a change between the two is already
    // absorbed rather than spoken.
    reactions: 'timeless',
    pads: 'timeless',
    // The same rack read the same way, cut down to what may close a break; it goes stale exactly
    // when `pads` does.
    stings: 'timeless',
    padUse: 'timeless',
    // The reactions' argument exactly, for a reading of the whole break: `SpeechService` drops a
    // delivery the engine does not claim at render time, so a model swapped between the writing and
    // the air costs the break its mood and never reaches an engine that would ignore it.
    deliveries: 'timeless',

    // What the station has already said and played this broadcast. Both are history, and history
    // only grows: a phrase spent twenty minutes ago is still spent, and a record played is still
    // played. The list being SHORT by the time the break airs is not a way of being untrue.
    recent: 'timeless',
    // The presenter's own last hour, which is history on exactly that argument.
    own: 'timeless',
    // The records those breaks were about, read for a guard and never spoken. History again: a
    // record the station talked about an hour ago was still talked about when this break airs.
    lately: 'timeless',
    played: 'timeless',

    // The bulletin, fetched against `airs_at` by `BulletinSource.storiesFor` and cut to the
    // operator's freshness window measured from that instant. A story inside the window when the
    // break was written is inside it when the break airs, because the window is hours wide and the
    // gap is minutes.
    stories: 'fetched-for-air',
    // Whether those stories are a repeat. A fact about the same fetch, true for as long as it is.
    recap: 'fetched-for-air',

    // The reading. `WeatherSource` declines one already too old to be true at air, which is the
    // `fetched-for-air` half, AND stamps `claims_reading_until` so drift past the projection is
    // caught as well. The stronger of the two is named here: the claim is what survives to the
    // hand-over. This row is the one this whole file exists because of.
    //
    // The verdict still holds now that the talk break can be given one, but the guard is CONDITIONAL
    // there: a break that was offered the reading and ignored it makes no claim, so none is stamped,
    // and a talk break that carries this field is not necessarily one that says anything about it.
    // `ModelTalkBreakWriter` asks `mentionsWeather`; the weather break stamps unconditionally. What
    // would change this row is a kind that reports a reading without that check.
    weather: 'claims-reading',
    // The expiry itself, which is the guard rather than anything a break says.
    weatherFreshUntil: 'not-spoken',
    // The next few hours, which are the reading's own rows said as sentences, and the reading's claim
    // covers them: a break carrying them is a weather break, which stamps unconditionally. Their
    // distances are measured from the projected `airs_at`, and drift inside the shelf life moves
    // "in about three hours" by less than the "about" already allows.
    weatherOutlook: 'claims-reading',

    // The day and its entries. What the entries SAY cannot stop being true — 1966 will be 1966 at
    // the slot — so the only perishable part is the word "today" in front of them, and every
    // phrasing for the kind says it. The window is the station's own calendar day, resolved against
    // `airs_at` by `AlmanacSource` and stamped as `claims_time_*` unconditionally by the writer, so
    // a break that survives to a day it was not written for is dropped at hand-over. The `stories`
    // row's fetched-for-air half is here too, and the claim is the stronger of the two.
    //
    // Conditional on the path, exactly as the weather row now is: the break about the date stamps
    // the day unconditionally, because every phrasing for that kind says "on this day"; a talk break
    // offered the entries stamps it only when `entriesUsed` says the script named one, since a link
    // that ignored the offer has claimed nothing about the date.
    almanac: 'claims-time',

    // Sourced claims about records the station has played. What a claim says about a record is as
    // true at the slot as at the write, and none of them is about "today", so there is no window to
    // stamp. What can change in between is the operator disliking the artist, which the store read
    // has already answered at the write and which a break minutes later is not worth a guard for.
    trivia: 'timeless',

    // The show that ended, the show starting and who presented the first. All three are facts about
    // the moment the clock changed the station over, which has already happened by the time the
    // request exists, so nothing can overtake them before the break airs. A recast after that moment
    // is the new host's to answer, and `SegmentRepository.recast` already rewrites a break in the
    // wrong character.
    changeover: 'timeless',

    // What the break is about, resolved by the caller out of the context below. A category or a
    // location: an operator's own word for a thing, and it does not stop being that word.
    subject: 'timeless',

    // The moment, in the four shapes a writer can use and the one a guard can. A phrasing that
    // names any of the first four stamps `claims_time_*`; `moment` is a number nothing is told,
    // carried for `namesWrongTimeOfDay` alone.
    clock: 'claims-time',
    greeting: 'claims-time',
    dayPart: 'claims-time',
    weekday: 'claims-time',
    occasion: 'claims-time',

    // The mood stage of the stretch the break airs in, resolved by `stretchMood` for `airs_at` rather
    // than for now, so a break written in a slot's first stage for a slot in its second is told the
    // second. A projection that slides across a stage boundary after the writing costs the break its
    // register and never a claim, because the prompt forbids naming the mood or saying a record is in it.
    mood: 'fetched-for-air',
    moment: 'not-spoken',

    // The show's festival, read for the instant the break is HEARD rather than now (`breakFestivalOf`), so
    // a festival over by the slot is handed nothing, and "on now" against "still to come" is decided for
    // that instant. Its dates are stored and said as dates, never as "this weekend", so they stay true
    // whatever the gap. The one exposure is an operator correcting the dates after the words were written,
    // which is the operator's own edit and as large as the write-ahead.
    festival: 'fetched-for-air',

    // When it airs, what it is worth at the model slot, and what asked for it. The first two are
    // scheduling. `context` is read by the writer for its kind and by nothing else, and no writer
    // reads it today: what a writer would say out of it is resolved into `subject` above before it
    // gets here. A writer that starts reading it directly puts this row back in question.
    airsAt: 'not-spoken',
    priority: 'not-spoken',
    context: 'not-spoken',
};
