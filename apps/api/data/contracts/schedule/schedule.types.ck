options {
    keys: {
        area: schedule
    }
}

# One stretch of the station's day: from this time, on these days, the station plays this
contract ScheduleSlot: {
    id: readonly string(min=1, max=100)
    label: string(max=200) # What the operator calls this stretch of the day. Becomes the broadcast's name
    startsAtMinutes: int(min=0, max=1439) # When it starts, as minutes past midnight on the station's clock
    endsAtMinutes: int(min=0, max=1439) # When it stops, in the same terms. Before the start means the block runs past midnight, which is ordinary for a late show; equal to it means a full twenty-four hours
    days?: array(int(min=0, max=6)) # The weekdays it runs on, Sunday 0. Absent or empty means every day
    sourcePluginId?: string(max=200) # The plugin the records come from. Absent, with no playlist, is a slot the station fills itself
    sourcePlaylistId?: string(max=500)
    sourceChartId?: string(max=400) # A published chart to play instead, as `pluginId:chartId`. An ALTERNATIVE to the playlist pair rather than a companion, and it wins if both are sent: a playlist names copies the station can already fetch and a chart names records it has to look up
    sourceChartOrder?: enum(countdown, ranked, unordered) # Which way round that chart is played. Absent is `countdown`, which ends on number one. Ignored without `sourceChartId`
    sourceStationPlaylistId?: uuid # A playlist the station owns to play instead, read from the station's own library when the block starts rather than from a provider. An ALTERNATIVE to the playlist pair, which it wins over, and to `sourceChartId`, which wins over it
    personaId?: string(max=100) # Who hosts this stretch of the day. Absent means the station's own active persona
    brief?: string(max=500) # What this stretch of the day is asked to play, in the operator's own words. The same ceiling `PutOnAirInput.brief` has, because a changeover builds one of those from this and the two boxes are one field set on the console
    description?: string(max=300) # What the show is, in a sentence or two, for the people listening: the timetable and now playing show it. Plain text, written by the operator, and never read into a prompt, which is what keeps it apart from `brief`, the presenter's own instruction that no listener is shown. Absent or empty is none, and nothing stands in for it. A rewrite that leaves it out keeps what the slot had; an empty string clears it
    eraFrom?: int(min=1900, max=2100) # The earliest release year this stretch of the day plays. Absent means no lower bound, and a record whose year the catalog does not know is played whatever the period
    eraTo?: int(min=1900, max=2100) # The latest release year, on the same terms. Set with `eraFrom` for a decade; either may stand alone
    moods?: array(enum(love, happiness, comfort, sadness, loneliness, anger, fear), max=4) # The moods this stretch of the day leans into, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. Records a model has judged to be in the stage's mood are a little more likely to be picked; nothing is ever kept off the air for it. One mood leans the whole slot one way. Absent or empty is no lean
    energyStages?: array(enum(low, medium, high), max=4) # The energy this stretch of the day leans to, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. `[low, medium, high]` builds up, `[high, low]` winds down, one value leans the whole slot. A record's energy is measured from its audio, and the records in the stage's third of those being chosen between are a little more likely to be picked; nothing is ever kept off the air for it. A rewrite that leaves it out keeps what the slot had; an empty list clears it
    avoidMoods?: array(enum(love, happiness, comfort, sadness, loneliness, anger, fear), max=6) # The moods this stretch of the day steers away from, for the whole of it. Records a model has judged to be in one are less likely to be picked, half as likely; nothing is ever kept off the air for it, and a never-play rule is the way to refuse a genre outright. Absent or empty avoids nothing
    breaks?: boolean # Whether the host talks between the records during this stretch of the day. Absent is the mode's own answer: a `rotation` talks and a `setlist` does not. Set it true on a `setlist` for a chart countdown with a host, which talks as often as the station does while the records play exactly as the setlist has them. A `feature` stays silent whatever this says
    callins?: boolean # Whether somebody phones in during this stretch of the day. Absent is no calls, exactly as it is when an operator puts a broadcast on air by hand; a `setlist` or a `feature` takes no calls whatever this says
    mixInSimilar?: boolean # Whether records that sound like this slot's playlist are mixed in among its records, one every `rotation.mixInEvery` records. Absent leaves the station's own setting standing, exactly as it does when an operator airs a playlist by hand; a slot with no playlist, or a `setlist` or a `feature`, never mixes whatever this says
    chartPositions?: boolean # Whether the host says where the chart placed each record it named: "number seven on the Hot 100". Absent is yes, exactly as it is when an operator puts a chart on air by hand. Set it false to air this slot's chart without its positions read out
    beds?: boolean # Whether the breaks the station writes during this stretch of the day air over a music bed: one of the library's `bed` recordings scoped to this slot or its host, or else one scoped to nobody. Absent is yes, wherever the library holds a bed for it. False keeps this show's breaks dry. A rewrite that leaves it out keeps what the slot had
    concerts?: boolean # Whether the host may mention an artist's next show near the station, when the record either side of a break is theirs and a concert plugin knows of one. Absent is no
    mixFlow?: MixFlow # The rules this stretch of the day's records pass before they air, drawn as a flow of nodes and wires: blocks, limits on a genre's share or count, records it requires. The station enforces them itself, on every record it proposes, which a brief cannot promise. Absent or with no nodes is no flow, and the show plays exactly as it would without one. A rewrite that leaves it out keeps what the slot had
    festivalId?: uuid # The festival this stretch of the day is built around, from `GET /festivals`. Its show plays the acts on the bill and its host may talk about the festival, from what the station holds about it, until its last day. Absent is no festival. Removing the festival clears this
    artistListIds?: array(uuid, max=8) # The lists of artists this stretch of the day plays from, from `GET /artist-lists`. Everyone on them, and every act the brief names, is one pool, and whoever has been off air longest comes first. What the brief rules out stays out. Absent when the show uses none. On a write, leaving it out keeps the lists the slot has and an empty one clears them. Removing a list takes it off every slot
    requestShow?: boolean # Whether this stretch of the day is a request show: each listener request placed in it is followed by records that sound like it, in place of what was planned. Absent is no. A `setlist` or a `feature` never has a request followed, since that would throw its own sequence away
    requestFollowOn?: int(min=0, max=10) # How many records follow each request on a request show. Absent is 4. Ignored unless `requestShow` is true
    repeatWindowDays?: int(min=0, max=365) # Days a record rests after airing before this stretch of the day may play it again, in place of the station's `rotation.repeatWindowDays`. 0 lifts the window. Absent keeps the mode's own answer: the station's for a `rotation`, none for a `setlist` or a `feature`. A lift never reaches a dislike or a never-play rule
    artistCooldownMinutes?: int(min=0, max=1440) # Minutes an artist rests after airing during this stretch of the day, in place of the station's `rotation.artistCooldownMinutes`. 0 lifts the cooldown, which is what an hour of one artist needs first. Absent keeps the mode's own answer, on `repeatWindowDays`' terms
    maxPerArtist?: int(min=0, max=100) # Most records by one artist in each batch the station programmes for this stretch of the day, in place of the station's `rotation.maxPerArtist`. 0 lifts the cap. Absent keeps the mode's own answer, on `repeatWindowDays`' terms
    writerOrder?: enum(model, station) # Which writer is asked first for this stretch of the day's breaks, in place of the station's `llm.breakWriterOrder`: `model`, with the station's own words underneath, or `station`, the phrasings, headlines and stories as written with the model underneath. Absent keeps the station's setting. Changes nothing while the model is switched off
    startsOn?: string(regex=/^\d{4}-\d{2}-\d{2}$/) # The first date this slot runs on, as `YYYY-MM-DD`, which makes it a SPECIAL rather than a weekly slot. On its dates a special takes over from the weekly schedule for its hours, and the weekly show resumes when it ends. Sent with `endsOn` or not at all
    endsOn?: string(regex=/^\d{4}-\d{2}-\d{2}$/) # The last date it runs on, inclusive. `days` still applies in between, so the Fridays in December are a range and a mask
    recurrence?: SpecialRecurrence # The rule that says which day this slot runs on, which makes it a SPECIAL that comes round by itself, in place of `startsOn` and `endsOn`. It runs for its hours on each day the rule falls on the station's calendar, and takes over from the weekly schedule as any special does. Sent with no `days`, since the rule says which day. Rewriting a slot that has a rule without naming its dates or a rule keeps the rule
    nextDate?: readonly string(min=10, max=10) # When a slot with a `recurrence` next runs, as `YYYY-MM-DD` on the station's calendar, counting today. Absent on any other slot, and when a list of dates has run out
    coHosts?: array(SlotCoHost, max=8) # Who presents beside the slot's host, in order: every night, on fixed nights, or as a visitor who turns up at random. At most three are on any one night; a visitor who wins a night that is already full sits it out
    guestHosts?: array(SlotGuestHost, max=8) # Hosts who sit in for this slot's own host on some nights, in precedence order: the first whose night it is takes it. A guest on fixed nights wins over one at random. Absent or empty is a slot its own host presents every time
    rotatingHosts?: array(string(min=1, max=100), max=12) # Makes this a GUEST SLOT: hosts who take turns presenting it, one a night, so everybody on the list presents once in every run of that many nights, in an order nobody can predict and never the same host two nights running. Each presents it as their own show. A guest slot names no `personaId` of its own and takes no `guestHosts`; co-hosts still sit beside whoever presents. Only the night that is on says who it is. A rewrite that leaves it out keeps what the slot had; an empty list makes it an ordinary slot again
    yearly?: boolean # Whether the special repeats every year on the same month and day, such as Halloween. Absent is a one-off. A yearly range may run past New Year and must be shorter than a year
    live?: boolean # Whether this special is a LIVE SHOW: a presenter booked to take the air through the live input. At its start the station arms the input with the special's name, exactly as Go live on the Desk does, and its own programme carries on until the encoder is heard; at its end an input still waiting for anybody is disarmed, and a presenter on the air is never cut. Only a special can be one, and it names no source. Absent is no
    resumePlaylist?: boolean # Whether a playlist slot picks its playlist up where it left off: each time it opens, it starts with the record after the last one from the playlist that aired, rather than from the top. Absent is no. A record no longer on the playlist starts it from the top again, and so does changing the slot's source. Ignored for a chart or a slot with no playlist
    shufflePlaylist?: boolean # Whether a playlist slot plays its playlist in a shuffled order rather than the playlist's own. The order is drawn afresh each time the block opens, so an operator's takeover that ends inside the block draws it again. A slot that shuffles does not pick its playlist up where it left off, whatever resumePlaylist says. Absent is no. Ignored for a chart or a slot with no playlist
    enabled?: boolean # Whether this slot runs. False keeps it without it ever going on air, and leaves it out of overlap until it is turned back on. Absent on a write leaves it as it is, and is on for a new slot
    mode: enum(rotation, setlist, feature)
    onEnd: enum(extend, repeat, stop)
}

# A host who sits in on a slot on some nights, saying whose show it usually is
contract SlotGuestHost: {
    personaId: string(min=1, max=100) # Who sits in. A host; a caller or a guest who drops by can never present a show
    days?: array(int(min=0, max=6)) # The nights they present, by the weekday the night begins on, Sunday 0. Send this or `everyN`, not both
    everyN?: int(min=2, max=366) # Or at random: about one of this slot's nights in this many, on nights nobody can predict. 7 is about one in seven
    cooldownDays?: int(min=0, max=366) # With `everyN`, the fewest days between two of their nights. Absent is half of `everyN`, so even one in seven never lands two nights running
}

# Somebody who presents beside a slot's host, every night or some of them
contract SlotCoHost: {
    personaId: string(min=1, max=100) # Who co-presents. A host; a caller or a guest who drops by can never present a show
    days?: array(int(min=0, max=6)) # The nights they co-present, by the weekday the night begins on, Sunday 0. Absent with no `everyN` is every night. Send this or `everyN`, not both
    everyN?: int(min=2, max=366) # Or as a visitor: about one of this slot's nights in this many, on nights nobody can predict
    cooldownDays?: int(min=0, max=366) # With `everyN`, the fewest days between two of their nights. Absent is half of `everyN`
}

# Which day a special comes round on. `ruleKind` says how, and which of the fields beside it count
contract SpecialRecurrence: {
    ruleKind: enum(fixed, weekday, easter, calendar, dates) # `fixed` is the same date every year, from `month` and `day`. `weekday` is the nth of a weekday in a month, from `month`, `ordinal` and `weekday`. `easter` is so many days from Western Easter Sunday, from `offsetDays`. `calendar` is a date in another calendar, from `calendar`, `calendarMonth` and `day`. `dates` is a list of dates, for what none of those can work out
    month?: int(min=1, max=12)
    day?: int(min=1, max=31) # The day of the month, in the rule's own calendar
    ordinal?: int(min=-1, max=5) # Which of that weekday in the month: 1 to 5, or -1 for the last. The fourth Thursday of November is `4`
    weekday?: int(min=0, max=6) # 0 is Sunday
    offsetDays?: int(min=-60, max=60) # Days from Easter Sunday: 0 is the day itself and -2 is Good Friday
    calendar?: enum(hebrew, islamic-umalqura) # `islamic-umalqura` is calculated, so a community going by the sighted moon may keep the day a day either side of it
    calendarMonth?: string(min=1, max=40) # The month in that calendar, as `GET /schedule/occasions` lists them
    dates?: array(string(min=10, max=10), max=100) # As `YYYY-MM-DD`. These run out, so a list needs refreshing
}

contract ScheduleSlotList: {
    slots: array(ScheduleSlot) # What the station runs: every slot that is not switched off
    switchedOff?: array(ScheduleSlot) # Slots kept but not running, in the same order. Absent when there are none
}

# A window of the station's day to draw
contract ScheduleTimetableQuery: {
    from?: string(min=10, max=10) # The first day to draw, as `YYYY-MM-DD` on the station's own calendar. Absent means the station's today, which is the only way a caller that does not know the station's timezone can anchor
    days?: int(min=1, max=31) # How many days from `from`. Defaults to a week
}

# The station's day as blocks, ready to draw
contract ScheduleTimetable: {
    from: string(min=10, max=10) # The range actually drawn, echoed so a caller steps forward and back by adding days to a string rather than by knowing the station's timezone
    days: int(min=1, max=31)
    occurrences: array(ScheduleOccurrence)
}

# One block: this slot, on this day, between these two times
contract ScheduleOccurrence: {
    slotId: string(min=1, max=100)
    label: string(max=200)
    start: string(min=19, max=19) # `YYYY-MM-DD HH:mm:ss` on the station's own clock, deliberately carrying no timezone offset: it is a reading rather than a moment, so it draws as written wherever the console is running
    end: string(min=19, max=19) # The same, exclusive. Every block stays inside one day, so a slot running past midnight arrives as two
    live?: boolean # Whether the block is a booked live show, when a presenter is meant to take the air through the live input. Absent is no
    description?: string(max=300) # What the show is, for the people listening, as its slot describes it. Absent when the slot has none, and nothing stands in for it: never the slot's brief, which is the presenter's
}

# Where a slot that resumes its playlist will pick it up. Empty when it would start from the top: the slot does not resume, has no playlist, has aired nothing from it yet, or the last record it aired is no longer on it
# A part of a slot that applying it to the show on air can change, or has to leave for its next occurrence
contract ScheduleSlotPart: enum(name, brief, era, moods, avoidMoods, rules, host, coHosts, source, mode, onEnd)

contract ScheduleSlotApplied: { # What applying a slot to the show on air changed now, and what waits for the slot's next occurrence
    applied: array(ScheduleSlotPart) # The parts the show on air follows from now on. Empty when it already matched the slot
    waiting: array(ScheduleSlotPart) # The parts that differ from the show on air and cannot change mid-show: its source, mode and end make a different programme, and its co-hosts are settled for the night. They apply the next time the slot comes round
    replanning: boolean # Whether the records still planned are being chosen again against the new programme. The ones already planned keep playing until the new set is ready, so nothing goes quiet while it is chosen
}

contract SlotPlaylistPosition: {
    title?: string(max=500) # The record the slot opens on next time, as the playlist names it. The station's rules still apply when it opens, so one it will not play by then is passed over
    artist?: string(max=500) # Its lead artist
}

# Which slot the clock says should be on right now, and what follows it
contract ScheduleNow: {
    now: string(min=19, max=19) # What time it is on the station's own clock, in the same zone-naive `YYYY-MM-DD HH:mm:ss` shape as a block's ends. It is here so a caller can say how much of the block is left without knowing the station's timezone: subtracting two readings taken in one frame is arithmetic, deriving one is not
    timezone?: string(min=1, max=100) # The IANA zone the station reads its clock in: `station.timezone`, or the machine's own when that is empty. Optional because a station from before it existed does not send it. For a console showing the station's time beside an operator's own when the two differ, which a zone-naive reading cannot tell it
    slotId?: string(max=100) # The slot in force at this instant. Absent means the station has no schedule
    hostPersonaId?: string(max=100) # Who presents tonight's night of the slot in force: a guest sitting in, or the slot's own host. Absent when it names nobody, which is the station's own host. Only the night that is ON is answered, so a guest who comes at random stays a surprise until their night begins
    coHostPersonaIds?: array(string(max=100), max=3) # Who presents beside tonight's host on the slot in force, in order. Only the night that is ON is answered, so a visitor stays a surprise until their night begins
    regularPersonaId?: string(max=100) # Whose show it usually is, while a guest sits in on the slot in force. Absent on an ordinary night, and while the station's own host would be the regular one
    airingSlotId?: string(max=100) # The slot the running order actually belongs to. Different from the one above while an operator's own choice holds, which it does until the next slot begins
    upcoming: array(ScheduleOccurrence) # The block on now, if there is one, and the few that follow it, earliest first. Empty for a station with nothing scheduled from here on. A gap is simply absent, exactly as it is on the timetable: what plays there is the sustaining source rather than a block
}

# A schedule as one file, to hand to another station. Each entry is a slot as this API writes it, with
# `personaKey` for `personaId`, `stationPlaylistName` for `sourceStationPlaylistId`, `personaKey` on each
# co-host and guest host, and keys in place of ids in `rotatingHosts`, since an id means nothing elsewhere. Each is read when it is imported, so one a
# station cannot use is reported rather than refusing the file
contract SchedulePack: {
    format: literal("deadair.schedule") # Says the file is a schedule file
    version: int(min=1) # The version of the document's shape. This station reads version 1
    name: string(min=1, max=100) # What the file is, as whoever made it would describe it
    slots: array(record(string, unknown), max=500)
}

# What an import did, and the schedule as it now stands
contract ScheduleImportResult: {
    plan: readonly PackImportPlan
    list: readonly ScheduleSlotList
}

