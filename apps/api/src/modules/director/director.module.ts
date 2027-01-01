import { Container, Registry } from 'injectkit';
import { Logger } from '@maroonedsoftware/logger';
import { ServerKitModule } from '@maroonedsoftware/koa';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { BreakPlanner } from './break.planner.js';
import { BreakRequestRepository } from './break.request.repository.js';
import { BreakWriterRegistry } from './break.writer.registry.js';
import { WarmUpWriter } from './warmup.writer.js';
import { JingleWriter } from './jingle.writer.js';
import { ModelNewsBreakWriter } from './model.news.break.writer.js';
import { ModelTalkBreakWriter } from './model.talk.break.writer.js';
import { NewsBreakWriter } from './news.break.writer.js';
import { ModelStoryBreakWriter } from './model.story.break.writer.js';
import { StoryBreakWriter } from './story.break.writer.js';
import { ReadLogStore } from './bulletin.read.store.js';
import { BulletinSource, CategoryWatch, ReadLog, RecapWatch } from './bulletin.source.js';
import { ModelWeatherBreakWriter } from './model.weather.break.writer.js';
import { WeatherBreakWriter } from './weather.break.writer.js';
import { WeatherSource } from './weather.source.js';
import { AlmanacBreakWriter } from './almanac.break.writer.js';
import { ModelAlmanacBreakWriter } from './model.almanac.break.writer.js';
import { AlmanacSource, SaidLog } from './almanac.source.js';
import { TriviaSource } from './trivia.source.js';
import { TriviaBreakWriter } from './trivia.break.writer.js';
import { ModelTriviaBreakWriter } from './model.trivia.break.writer.js';
import { ModelWelcomeWriter } from './model.welcome.writer.js';
import { ModelDedicationWriter } from './model.dedication.writer.js';
import { DedicationWriter } from './dedication.writer.js';
import { TalkBreakWriter } from './talk.break.writer.js';
import { WelcomeAnnouncer } from './welcome.announcer.js';
import { BreakingNewsWatch } from './breaking.news.watch.js';
import { LiveHandOver } from './live.handover.js';
import { DislikeVeto } from './dislike.veto.js';
import { WelcomeWriter } from './welcome.writer.js';
import { ChangeoverWriter } from './changeover.writer.js';
import { ModelChangeoverWriter } from './model.changeover.writer.js';
import { ChangeoverSource } from './changeover.source.js';
import { BreakRequestBuilder } from './break.request.builder.js';
import { CandidatesRepository } from './candidates.repository.js';
import { ClockBandRepository } from './clock.band.repository.js';
import { ClockService } from './clock.service.js';
import { BreakKindCatalog } from './break.kind.catalog.js';
import { AuthoredKinds } from './authored.break.writer.js';
import { BreakKindRepository } from './break.kind.repository.js';
import { BreakKindsService } from './break.kinds.service.js';
import { BreakKindFileService } from './break.kind.file.service.js';
import { errorText } from '#modules/shared/error.text.js';
import { BlockRulesRepository } from './block.rules.repository.js';
import { SteerInForce } from './steer.in.force.js';
import { BlockRulesService } from './block.rules.service.js';
import { TalkDirectionRepository } from './talk.direction.repository.js';
import { TalkDirectionService } from './talk.direction.service.js';
import { NeverPlay } from './never.play.js';
import { AdvisoryWatch } from './advisory.watch.js';
import { BreakFloorWatch } from './break.floor.watch.js';
import { EraWatch } from './era.watch.js';
import { TagWatch } from './tag.watch.js';
import { RepeatWatch } from './repeat.watch.js';
import { CatalogSetGenerator } from './catalog.set.generator.js';
import { ChartSetGenerator } from './chart.set.generator.js';
import { ModelSetGenerator } from './model.set.generator.js';
import { BriefArtists } from './brief.artists.js';
import { BriefActs } from './brief.acts.js';
import { ShowActs } from './show.acts.js';
import { Shortlist } from './shortlist.js';
import { BriefArtistSetGenerator } from './brief.artist.set.generator.js';
import { FestivalBill } from './festival.bill.js';
import { FestivalSetGenerator } from './festival.set.generator.js';
import { SimilarPicker } from './similar.picker.js';
import { TagSetGenerator } from './tag.set.generator.js';
import { SimilarSetGenerator } from './similar.set.generator.js';
import { DirectorConsoleService } from './director.console.service.js';
import { SlotAirService } from './slot.air.service.js';
import { SlotPlaylistService } from './slot.playlist.service.js';
import { DirectorService } from './director.service.js';
import { PickResolver } from './pick.resolver.js';
import { RefillPreemption } from './refill.preemption.js';
import { MixFlowReader } from './mix.flow.reader.js';
import { ArtistGenreRepository } from './artist.genre.repository.js';
import { ArtistGenreService } from './artist.genre.service.js';
import { MixJudgeRepository } from './mix.judge.repository.js';
import { MixJudgeService } from './mix.judge.service.js';
import { MixDraftService } from './mix.draft.service.js';
import { MixRequireSetGenerator } from './mix.require.set.generator.js';
import { PlayHistoryRepository } from './play.history.repository.js';
import { AsRunRepository } from './as.run.repository.js';
import { RouteRepository } from './route.repository.js';
import { RouteService } from './route.service.js';
import { TrackSkipsRepository } from './track.skips.repository.js';
import { ProviderTrackLookup } from './provider.track.lookup.js';
import { SetGenerator } from './set.generator.js';
import { SetGeneratorChain } from './set.generator.chain.js';
import { StationAirRepository } from './station.air.repository.js';
import { StationLineupRepository } from './station.lineup.repository.js';

/**
 * The station's programming: the one running order it is airing, and the actor
 * that owns it.
 *
 * Registered after PlayoutModule, whose singleton `Rundown` the director drives,
 * and after CatalogModule and PlaylistsModule, which are where its tracks come
 * from. Nothing in the chassis reaches back into it.
 */
export const DirectorModule: ServerKitModule = {
    name: 'Director',
    setup: async (registry: Registry, _: AppConfig) => {
        // Scoped like every other repository here: the job runner gives each
        // execution its own scope, so these are per-run there and per-request on
        // the request path.
        registry.register(StationLineupRepository).useClass(StationLineupRepository).asScoped();
        registry.register(StationAirRepository).useClass(StationAirRepository).asScoped();
        registry.register(PlayHistoryRepository).useClass(PlayHistoryRepository).asScoped();
        registry.register(AsRunRepository).useClass(AsRunRepository).asScoped();
        registry.register(RouteRepository).useClass(RouteRepository).asScoped();
        registry.register(RouteService).useClass(RouteService).asScoped();
        registry.register(TrackSkipsRepository).useClass(TrackSkipsRepository).asScoped();
        registry.register(CandidatesRepository).useClass(CandidatesRepository).asScoped();
        // What the station has been asked to say, as opposed to what its own rules decided. Scoped
        // like the rest: the director opens a scope per unit of work and the render job gets one per
        // execution, and both write these rows.
        registry.register(BreakRequestRepository).useClass(BreakRequestRepository).asScoped();
        // The station's format clock. Scoped for the same reason, and read by two things that are
        // not each other's callers: the break planner's pass and the production scheduler's.
        registry.register(ClockBandRepository).useClass(ClockBandRepository).asScoped();

        // The selection seam, and its ranking. Shaped exactly like the writer seam below and for
        // the same reason: several bindings may choose what the station plays, THIS ORDER is the
        // preference order, and the deterministic draw stays the floor by being the final entry.
        // The one difference is that the chain TOPS UP rather than falling through — a generator
        // that named six of fifteen has done most of the job — which is why a set is not a break.
        // The acts a brief names, longest off air first. Scoped with the two repositories it reads.
        registry.register(BriefArtists).useClass(BriefArtists).asScoped();
        // What every binding that programmes by a show's acts asks, so they cannot disagree about who they are.
        registry.register(ShowActs).useClass(ShowActs).asScoped();
        // Those acts plus the ones only a similarity source knows, with the store filled for them. See `brief.acts.ts`.
        registry.register(BriefActs).useClass(BriefActs).asScoped();
        // The screened list a model chooses from when a brief names its acts. See `shortlist.ts`.
        registry.register(Shortlist).useClass(Shortlist).asScoped();
        registry.register(ModelSetGenerator).useClass(ModelSetGenerator).asScoped();
        registry.register(ChartSetGenerator).useClass(ChartSetGenerator).asScoped();
        registry.register(SimilarPicker).useClass(SimilarPicker).asScoped();
        registry.register(SimilarSetGenerator).useClass(SimilarSetGenerator).asScoped();
        registry.register(TagSetGenerator).useClass(TagSetGenerator).asScoped();
        registry.register(BriefArtistSetGenerator).useClass(BriefArtistSetGenerator).asScoped();
        // Scoped, so a refill or a break reads its show's festival once and the next one reads it fresh.
        registry.register(FestivalBill).useClass(FestivalBill).asScoped();
        registry.register(FestivalSetGenerator).useClass(FestivalSetGenerator).asScoped();
        registry.register(MixRequireSetGenerator).useClass(MixRequireSetGenerator).asScoped();
        // A SINGLETON among scoped generators, and only because it holds one boolean. The draw
        // below discovers that the advisory policy has left the station nothing to play, and a feed
        // producer writes on edges — so the flag saying "already said this" has to outlive the
        // per-refill scope the discovery happens in. See `AdvisoryWatch`.
        registry.register(AdvisoryWatch).useClass(AdvisoryWatch).asSingleton();
        // A singleton for the same reason: the write job that observes it is scoped, and the run it
        // watches spans many writes. See `BreakFloorWatch`.
        registry.register(BreakFloorWatch).useClass(BreakFloorWatch).asSingleton();
        // Its sibling, singleton for the same reason and holding a little more: the PERIOD it last
        // reported on, so an operator who narrows a decade after reading the first row is answered
        // again rather than suppressed. See `EraWatch`.
        registry.register(EraWatch).useClass(EraWatch).asSingleton();
        // Its sibling for a steered genre nobody tags, singleton for the same reason. See `TagWatch`.
        registry.register(TagWatch).useClass(TagWatch).asSingleton();
        // The repeat window giving way to fill a batch, for the same reason. See `RepeatWatch`.
        registry.register(RepeatWatch).useClass(RepeatWatch).asSingleton();
        registry.register(CatalogSetGenerator).useClass(CatalogSetGenerator).asScoped();
        // How the model binding tells the job that a break took the model off it, which is the one
        // way a refill can come back thin that is worth asking again about. SCOPED, unlike the watch
        // above and for the opposite reason: this says "the refill running in THIS scope was
        // interrupted", and a singleton would let one refill's interruption buy another one a retry.
        registry.register(RefillPreemption).useClass(RefillPreemption).asScoped();
        registry.register(MixFlowReader).useClass(MixFlowReader).asScoped();
        registry.register(ArtistGenreRepository).useClass(ArtistGenreRepository).asScoped();
        registry.register(ArtistGenreService).useClass(ArtistGenreService).asScoped();
        registry.register(MixJudgeRepository).useClass(MixJudgeRepository).asScoped();
        registry.register(MixJudgeService).useClass(MixJudgeService).asScoped();
        registry.register(MixDraftService).useClass(MixDraftService).asScoped();
        registry
            .register(SetGenerator)
            .useFactory(
                (container: Container) =>
                    // The model first and the catalog draw last, which is the whole of how they are
                    // ranked. Everything the model can do wrong is topped up by the entry below it,
                    // and the entry below it cannot fail.
                    //
                    // The chart sits between them, and that position is an argument rather than a
                    // gap to fill. Above the floor, because a published chart is a stronger claim
                    // about what to play than a weighted draw from whatever the library holds.
                    // Below the model, because the model can act on the operator's brief and this
                    // can only choose which chart to read — and because a chart takes only the
                    // share `rotation.chartMix` allows, so it must not get first refusal on a batch
                    // the model was going to programme properly.
                    //
                    // The similarity binding sits behind the chart on a weaker version of the same
                    // argument: a chart is a claim somebody published, and a neighbour of something
                    // that happened to air is an inference from the station's own recent history.
                    // Both take only their configured share, so the order between them decides who
                    // gets the good slots rather than who gets any.
                    //
                    // Records tagged with a steered genre sit between the chart and the similarity
                    // binding. Below the chart, which is a claim somebody published; above the
                    // neighbours, because a steer is something the operator asked for now and a
                    // neighbour is an inference from what happened to air. Both take only their share.
                    // See `TagSetGenerator`.
                    //
                    // The brief's own acts go FIRST, ahead of the model, and only for their share.
                    // A slow model works down a brief from the top and runs out of time near it, so
                    // behind the model the acts at the far end of the brief would get whatever the
                    // model left, which on a model that answers in full is nothing. Ahead of it they
                    // get their share every refill and the model is asked for fewer records. See
                    // `BriefArtistSetGenerator`.
                    //
                    // A festival show's bill goes ahead of even those, for its share: the show is made
                    // of its bill, and the brief's acts and the model have the rest of the hour. See
                    // `FestivalSetGenerator`.
                    //
                    // And what a show's mix flow REQUIRES goes ahead of all of it: a record the show
                    // has promised is not a share of the hour. See `MixRequireSetGenerator`.
                    new SetGeneratorChain(
                        [
                            container.get(MixRequireSetGenerator),
                            container.get(FestivalSetGenerator),
                            container.get(BriefArtistSetGenerator),
                            container.get(ModelSetGenerator),
                            container.get(ChartSetGenerator),
                            container.get(TagSetGenerator),
                            container.get(SimilarSetGenerator),
                            container.get(CatalogSetGenerator),
                        ],
                        container.get(ActivityRecorder),
                        container.get(AppConfig),
                        container.get(Logger),
                    ),
            )
            .asScoped();
        // The rung under the resolver: a record the catalog has never seen, found at a provider and
        // taken into the library. Scoped with the plugin registry and invoker it reads.
        registry.register(ProviderTrackLookup).useClass(ProviderTrackLookup).asScoped();
        registry.register(PickResolver).useClass(PickResolver).asScoped();

        // The writer seam, keyed by `segments.kind`. The list is explicit rather than discovered,
        // following `ToolRegistry`: what the station can say is one readable line here instead of
        // the sum of whatever registered itself. Several writers may claim one kind and THIS ORDER
        // is the preference order — a model binding goes in front of `TalkBreakWriter` rather than
        // instead of it, and the registry falls through to whatever is last when the ones above it
        // decline. So the station's own words stay the floor by being the final entry.
        registry.register(ModelTalkBreakWriter).useClass(ModelTalkBreakWriter).asScoped();
        registry.register(TalkBreakWriter).useClass(TalkBreakWriter).asScoped();
        registry.register(ModelWelcomeWriter).useClass(ModelWelcomeWriter).asScoped();
        registry.register(WelcomeWriter).useClass(WelcomeWriter).asScoped();
        registry.register(ModelDedicationWriter).useClass(ModelDedicationWriter).asScoped();
        registry.register(DedicationWriter).useClass(DedicationWriter).asScoped();
        registry.register(ModelChangeoverWriter).useClass(ModelChangeoverWriter).asScoped();
        registry.register(ChangeoverWriter).useClass(ChangeoverWriter).asScoped();
        registry.register(ModelNewsBreakWriter).useClass(ModelNewsBreakWriter).asScoped();
        registry.register(NewsBreakWriter).useClass(NewsBreakWriter).asScoped();
        registry.register(ModelWeatherBreakWriter).useClass(ModelWeatherBreakWriter).asScoped();
        registry.register(WeatherBreakWriter).useClass(WeatherBreakWriter).asScoped();
        registry.register(ModelAlmanacBreakWriter).useClass(ModelAlmanacBreakWriter).asScoped();
        registry.register(AlmanacBreakWriter).useClass(AlmanacBreakWriter).asScoped();
        registry.register(ModelTriviaBreakWriter).useClass(ModelTriviaBreakWriter).asScoped();
        registry.register(TriviaBreakWriter).useClass(TriviaBreakWriter).asScoped();
        registry.register(ModelStoryBreakWriter).useClass(ModelStoryBreakWriter).asScoped();
        registry.register(StoryBreakWriter).useClass(StoryBreakWriter).asScoped();
        registry.register(WarmUpWriter).useClass(WarmUpWriter).asScoped();
        registry.register(JingleWriter).useClass(JingleWriter).asScoped();
        // What the station has already read out. A SINGLETON beside the scoped source below, for the
        // same reason `AdvisoryWatch` is one among the scoped generators: "the station already said
        // this" has to outlive the scope that discovered it. It was a field on `BulletinSource` and
        // therefore per-job, which made it inert — ten consecutive bulletins read the same three
        // stories on 19 August. Written through to Redis, so a release does not hand the window back:
        // forgetting it on every restart read one story in three bulletins on 21 October. See `ReadLog`.
        registry.register(ReadLogStore).useClass(ReadLogStore).asSingleton();
        registry.register(ReadLog).useClass(ReadLog).asSingleton();
        // A singleton for the same reason and one kind of fact over: which categories the clock asks
        // for and the feeds never fill. An edge flag on the scoped source below would reset every
        // bulletin, and the activity feed would take a row every half hour. See `CategoryWatch`.
        registry.register(CategoryWatch).useClass(CategoryWatch).asSingleton();
        // The same, for bulletins repeating what they read before. See `RecapWatch`.
        registry.register(RecapWatch).useClass(RecapWatch).asSingleton();
        // Scoped with the `NewsService` it reads — which is why the log above is registered apart
        // from it rather than made a singleton itself, since that would capture a scoped
        // `NewsService` at the root. What a bulletin is written FROM, fetched once for whichever
        // writer takes it, so the model and the floor read the same headlines.
        registry.register(BulletinSource).useClass(BulletinSource).asScoped();
        // Its opposite number, scoped with the `WeatherService` it reads. It needs no read log and no
        // watch beside it, and that asymmetry is the point rather than an omission: a bulletin must
        // not repeat a story, and a weather break repeating a temperature that has not changed is
        // the station being right twice.
        registry.register(WeatherSource).useClass(WeatherSource).asScoped();
        // What the station has already said about today's date. A SINGLETON for `ReadLog`'s reason
        // and with a sharper need for it: two bands reading the same anniversary an hour apart are
        // both correct, so nothing else in the tree could ever notice. Registered ahead of the
        // scoped source and the writers, all three of which hold it.
        registry.register(SaidLog).useClass(SaidLog).asSingleton();
        // The third source, scoped with the `AlmanacService` it reads. It needs no watch beside it,
        // unlike the bulletin: a day that has run out of entries is the station working correctly
        // rather than a subject that matches nothing, and the source says so in the log.
        registry.register(AlmanacSource).useClass(AlmanacSource).asScoped();
        // Claims about the station's own music, scoped with the fact repository it reads. No log beside
        // it: the store's own `last_used_at` is what keeps a claim from being said twice, and the
        // writers stamp it. See `TriviaSource`.
        registry.register(TriviaSource).useClass(TriviaSource).asScoped();
        // The fourth, scoped with the persona repository it reads. It fetches nothing: the request
        // carried the facts, and this only decides whether the host who finished is somebody else.
        registry.register(ChangeoverSource).useClass(ChangeoverSource).asScoped();
        // What a break's writers are handed, read from the four sources above and the rest of the
        // moment. Scoped with them, since the job runner gives each execution its own scope.
        registry.register(BreakRequestBuilder).useClass(BreakRequestBuilder).asScoped();
        registry
            .register(BreakWriterRegistry)
            .useFactory(
                (container: Container) =>
                    new BreakWriterRegistry(
                        // The model first and the station's own words last, which is the whole of
                        // how they are ranked. Everything the model can do wrong falls through to
                        // the line below it, and the line below it cannot fail.
                        // The welcome is a second KIND rather than a third writer of the first: a
                        // greeting looks forward and a talk break looks back, so a writer for one is
                        // wrong for the other whatever it is handed. Each kind is ranked the same
                        // way within itself — the model in front, the station's own words as the
                        // floor behind it.
                        [
                            container.get(ModelTalkBreakWriter),
                            container.get(TalkBreakWriter),
                            container.get(ModelWelcomeWriter),
                            container.get(WelcomeWriter),
                            // A dedication: a listener's words in front of the record they asked for.
                            // The model passes the message on in its own words and is refused if it
                            // repeats it; the floor names the two people and never reads the message.
                            container.get(ModelDedicationWriter),
                            container.get(DedicationWriter),
                            // The third kind, ranked the same way within itself. It is the one where
                            // the floor is not merely a safety net: reading a published headline
                            // cannot be wrong about the news, and everything a model adds to that is
                            // something a listener has no way to check.
                            container.get(ModelNewsBreakWriter),
                            container.get(NewsBreakWriter),
                            // The fourth kind, ranked the same way, and the safety property reads
                            // from the other end of the bulletin's: a bulletin cannot be wrong about
                            // the news if it quotes, and this cannot be wrong about the weather if it
                            // states only the figures a service reported. So the model above is
                            // checked harder than any other here — a script naming a temperature the
                            // station was never given is refused outright.
                            container.get(ModelWeatherBreakWriter),
                            container.get(WeatherBreakWriter),
                            // The seventh kind, ranked the same way, and the floor under it is the
                            // strictest in this list: it frames a sentence somebody else published
                            // and may not touch a word of it, so the claim and its evidence are the
                            // same span. The model above earns its place by saying the anniversary
                            // as a presenter would and is checked the weather's way for it — a year
                            // the station was never given is refused outright.
                            container.get(ModelAlmanacBreakWriter),
                            container.get(AlmanacBreakWriter),
                            // The tenth kind, a piece of trivia about the station's own music,
                            // ranked the same way, and its floor is the almanac's: it reads a stored
                            // claim out word for word, and the claim carries the article that
                            // supports it. The model above is held to the years it was shown.
                            container.get(ModelTriviaBreakWriter),
                            container.get(TriviaBreakWriter),
                            // The fifth kind, ranked the same way and inverted underneath: the
                            // floor here is not a pool of phrasings but the operator's own prose,
                            // because a story is already written down. So a station with no model
                            // still tells it, and the model earns its place by TELLING it rather
                            // than reading it. See `StoryBreakWriter`.
                            container.get(ModelStoryBreakWriter),
                            container.get(StoryBreakWriter),
                            // The sixth kind, and the other one with no model in front of it. A
                            // holding message is wanted at exactly the moment the station is least
                            // able to produce anything, so a binding that could be slow would
                            // arrive after the records it was covering for. See `WarmUpWriter`.
                            container.get(WarmUpWriter),
                            // The eighth kind, and the third with no model in front of it. A jingle
                            // is a fixed line the listener is meant to recognise, so a model would
                            // add variety to the one thing that should not vary. See `JingleWriter`.
                            container.get(JingleWriter),
                            // The ninth kind, the change of programme, ranked the same way. The floor
                            // is enough on its own: what it says is two show names and a host's, all
                            // of them the operator's own words. The model earns its place by saying
                            // it as that host would. See `ChangeoverWriter`.
                            container.get(ModelChangeoverWriter),
                            container.get(ChangeoverWriter),
                        ],
                        container.get(Logger),
                        // The kinds an operator writes (Ideas #24), asked only for a kind nothing
                        // above claims, and only while there is a model to write one.
                        [container.get(AuthoredKinds)],
                    ),
            )
            .asScoped();

        // Scoped with the repository it reads. Called from the director's own pass, which is the
        // one thing that may change the running order.
        registry.register(BreakPlanner).useClass(BreakPlanner).asScoped();
        // ExtendLineupJob is deliberately NOT registered here. JobsModule registers
        // every class in `JobMappings` itself, transient, and registering it twice is
        // a boot failure rather than a merge.

        // The reactor is a singleton by necessity, not for tidiness: it holds the
        // rundown subscriptions and the running order itself, and a per-request copy
        // would give every caller a different, empty view of what the station is doing.
        registry.register(DirectorService).useClass(DirectorService).asSingleton();
        // Its request-facing half is scoped like any other service, and only holds a
        // reference to the singleton above.
        registry.register(DirectorConsoleService).useClass(DirectorConsoleService).asScoped();
        // Where a slot that resumes its playlist got to, for the schedule page. Scoped beside the console
        // it reads the playlist through.
        registry.register(SlotPlaylistService).useClass(SlotPlaylistService).asScoped();
        registry.register(SlotAirService).useClass(SlotAirService).asScoped();
        // The operator's half of the format clock. Scoped like every other request-facing service,
        // and it tells the director nothing: a band is read off the table on the next commit pass.
        registry.register(ClockService).useClass(ClockService).asScoped();
        // The kinds of break an operator writes (Ideas #24): the rows, the console's half of them, and
        // the switched-on ones held in memory, because the registry answers `canWrite` from memory.
        registry.register(BreakKindRepository).useClass(BreakKindRepository).asScoped();
        registry.register(BreakKindsService).useClass(BreakKindsService).asScoped();
        registry.register(BreakKindFileService).useClass(BreakKindFileService).asScoped();
        registry.register(BreakKindCatalog).useClass(BreakKindCatalog).asSingleton();
        registry.register(AuthoredKinds).useClass(AuthoredKinds).asScoped();
        // Never-play rules and the genre steer: the repository is read by the pick path as well as
        // the console, so it is scoped like every other repository here. See `block.rules.ts`.
        registry.register(BlockRulesRepository).useClass(BlockRulesRepository).asScoped();
        registry.register(BlockRulesService).useClass(BlockRulesService).asScoped();
        registry.register(NeverPlay).useClass(NeverPlay).asScoped();
        // Which lean holds for a refill: the steer set by hand, or else the seasons in force. The one
        // place the catalog draw, the tag source and the model ask. See `steer.in.force.ts`.
        registry.register(SteerInForce).useClass(SteerInForce).asScoped();
        // The talk direction: the steer's sibling for what the presenters say. Read by the break
        // builder and the production writer as well as the console. See `talk.direction.repository.ts`.
        registry.register(TalkDirectionRepository).useClass(TalkDirectionRepository).asScoped();
        registry.register(TalkDirectionService).useClass(TalkDirectionService).asScoped();

        // The first producer on the station bus: somebody tuned in, so ask for a greeting. A
        // singleton because it holds a subscription, and its own class rather than a branch in the
        // director because what the station does about a listener arriving is a programming decision
        // and should be one readable file.
        registry.register(WelcomeAnnouncer).useClass(WelcomeAnnouncer).asSingleton();
        registry.register(LiveHandOver).useClass(LiveHandOver).asSingleton();
        // The second producer, with no bus: the news it watches is registered BEFORE this module, so
        // it imports `NewsService` and posts to the director directly. A singleton because it holds
        // a timer and remembers which stories it has seen. See `BreakingNewsWatch`.
        registry.register(BreakingNewsWatch).useClass(BreakingNewsWatch).asSingleton();

        // The second subscriber, for the same reasons: an operator disliked something in the
        // catalog, which is registered before this module and so cannot reach it by import, and
        // what the running order does about that is a programming decision.
        registry.register(DislikeVeto).useClass(DislikeVeto).asSingleton();
    },

    ready: async (container: Container, signal: AbortSignal) => {
        if (signal.aborted) return;

        // Before the director, so its first pass already knows which kinds an operator has switched
        // on. A failure leaves the catalog empty: the station's own kinds air as they always did, and
        // an authored one waits for the next save to be read.
        try {
            await container.get(BreakKindCatalog).refresh();
        } catch (error) {
            container.get(Logger).error('director: the kinds of break you wrote could not be read; none of them will air until one is saved', {
                error: errorText(error),
            });
        }

        // In `ready` rather than `start`: it reads what was on air before the restart,
        // which is work the first request does not depend on, and it drives a rundown
        // whose own pusher only begins in PlayoutModule's ready.
        await container.get(DirectorService).start();

        // After the director, and it has to be: a greeting asked for before the running order has
        // been read back is one declined for a station that is not airing anything.
        container.get(WelcomeAnnouncer).start();
        // After the director for the same reason: a story asked for before the running order has
        // been read back is declined for a station that is not airing anything.
        container.get(BreakingNewsWatch).start();
        // A presenter on the live input taking the air, and handing it back.
        container.get(LiveHandOver).start();
        // After the director too, and for a narrower version of the same reason: a veto against an
        // order that has not been read back yet would find nothing on air and do nothing, silently.
        container.get(DislikeVeto).start();
    },

    shutdown: async (container: Container) => {
        // First, so nothing asks for a greeting while the director is flushing what it holds.
        container.get(WelcomeAnnouncer).stop();
        container.get(BreakingNewsWatch).stop();
        container.get(LiveHandOver).stop();
        // Beside it, and for its reason: nothing should be editing the running order while the
        // director is flushing what it holds.
        container.get(DislikeVeto).stop();
        // Awaited: the stop flushes whatever the persist throttle owes, and a shutdown that did
        // not wait would cost the station its last couple of seconds of transitions and replay a
        // record for them.
        await container.get(DirectorService).stop();
    },
};
