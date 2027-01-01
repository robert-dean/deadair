import { AuthenticationFactorRouter } from './authentication.factor.router.js';
import { AuthenticationRouter } from './authentication.router.js';
import { AuthenticationSessionsRouter } from './authentication.sessions.router.js';
import { AuthenticationApikeysRouter } from './authentication.apikeys.router.js';
import { ActivityRouter } from './activity.router.js';
import { MetricsRouter } from './metrics.router.js';
import { MetricsOtlpRouter } from './metrics.otlp.router.js';
import { HistoryRouter } from './history.router.js';
import { ArtBreaksRouter } from './art.breaks.router.js';
import { ArtPersonasRouter } from './art.personas.router.js';
import { ArtRouter } from './art.router.js';
import { CatalogRouter } from './catalog.router.js';
import { ChartsRouter } from './charts.router.js';
import { NewsRouter } from './news.router.js';
import { NarrationsRouter } from './narrations.router.js';
import { PodcastsRouter } from './podcasts.router.js';
import { HealthRouter } from './health.router.js';
import { ClockRouter } from './clock.router.js';
import { BreakKindsRouter } from './break.kinds.router.js';
import { ArtistListsRouter } from './artist.lists.router.js';
import { FestivalsRouter } from './festivals.router.js';
import { OccasionsRouter } from './occasions.router.js';
import { RulesRouter } from './rules.router.js';
import { DirectionRouter } from './direction.router.js';
import { DirectorRouter } from './director.router.js';
import { PlaylistsRouter } from './playlists.router.js';
import { StationPlaylistsRouter } from './station.playlists.router.js';
import { NowplayingRouter } from './nowplaying.router.js';
import { PersonasRouter } from './personas.router.js';
import { PersonasAuditionsRouter } from './personas.auditions.router.js';
import { ProductionsRouter } from './productions.router.js';
import { PlayoutRouter } from './playout.router.js';
import { PluginsRouter } from './plugins.router.js';
import { RenderRouter } from './render.router.js';
import { ScheduleRouter } from './schedule.router.js';
import { SettingsRouter } from './settings.router.js';
import { LanguagesRouter } from './languages.router.js';
import { TopicsRouter } from './topics.router.js';
import { StationRouter } from './station.router.js';
import { TracesRouter } from './traces.router.js';
import { LogsRouter } from './logs.router.js';
import { StreamRouter } from './stream.router.js';
import { StreamArchiveRouter } from './stream.archive.router.js';
import { StreamListenersRouter } from './stream.listeners.router.js';
import { StorageRouter } from './storage.router.js';
import { OnboardingRouter } from './onboarding.router.js';
import { OAuthProtocolRouter } from './oauth.protocol.router.js';
import { AssetLinksRouter } from './assetlinks.router.js';
import { OauthRouter } from './oauth.router.js';
import { McpRouter } from '../mcp/mcp.router.js';
import { MessagingRouter } from './messaging.router.js';
import { EventsRouter } from './events.router.js';
import { RequestsRouter } from './requests.router.js';
import { RequestsPartyRouter } from './requests.party.router.js';
import { UsersRouter } from './users.router.js';
import { InvitationsRouter } from './invitations.router.js';
import { OutputsRouter } from './outputs.router.js';
import { BackupRouter } from './backup.router.js';

export const routers = [
    HealthRouter,
    AuthenticationRouter,
    AuthenticationFactorRouter,
    AuthenticationSessionsRouter,
    AuthenticationApikeysRouter,
    // Hand-written rather than generated: its status codes and error bodies are the OAuth RFCs', which
    // a generated route cannot produce. See the router.
    OAuthProtocolRouter,
    // Hand-written: Digital Asset Links fixes its path, at the origin. See the router.
    AssetLinksRouter,
    OauthRouter,
    // Hand-written, and lives with the tools in `src/mcp`: the generated one would not carry the
    // `oauth.grant` guard. See the router.
    McpRouter,
    // BEFORE `ArtRouter`, and that is load-bearing rather than alphabetical: `/art/breaks` also
    // matches `/art/{id}` and `/art/breaks/{kind}` matches `/art/{id}/{filename}`. Koa matches in
    // the order routers are registered, so with these the other way round every one of these
    // operations answers 400 from the uuid check on the route above it, and never runs. See
    // `art.breaks.ck` and the test that pins it.
    ArtBreaksRouter,
    ArtPersonasRouter,
    ArtRouter,
    ActivityRouter,
    MetricsRouter,
    MetricsOtlpRouter,
    HistoryRouter,
    CatalogRouter,
    ChartsRouter,
    NewsRouter,
    PodcastsRouter,
    NarrationsRouter,
    PlaylistsRouter,
    StationPlaylistsRouter,
    PlayoutRouter,
    NowplayingRouter,
    DirectorRouter,
    ClockRouter,
    BreakKindsRouter,
    OccasionsRouter,
    FestivalsRouter,
    ArtistListsRouter,
    RulesRouter,
    DirectionRouter,
    RenderRouter,
    PersonasRouter,
    PersonasAuditionsRouter,
    ScheduleRouter,
    ProductionsRouter,
    PluginsRouter,
    TopicsRouter,
    StationRouter,
    TracesRouter,
    LogsRouter,
    StreamRouter,
    StreamArchiveRouter,
    StreamListenersRouter,
    SettingsRouter,
    LanguagesRouter,
    StorageRouter,
    OnboardingRouter,
    MessagingRouter,
    EventsRouter,
    RequestsRouter,
    RequestsPartyRouter,
    UsersRouter,
    InvitationsRouter,
    OutputsRouter,
    BackupRouter,
];
