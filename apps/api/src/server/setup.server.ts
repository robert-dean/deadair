import { ConsoleLogger } from '@maroonedsoftware/logger';
import { AppConfigBuilder, AppConfigResolverEnv, AppConfigSourceDotenv, AppConfigSourceEnv } from '@maroonedsoftware/appconfig';
import { settingsConfigSource } from './settings.config.source.js';
import { setConfigStore } from './config.store.js';
import { setupMiddleware } from './setup.middleware.js';
import { routers } from '#routes/routes.setup.js';
import { Settings } from 'luxon';
import { modules } from '#src/modules/modules.js';
import { ServerKitRouterType, ServerKitServerBuilder, defaultParserMappings, JsonParserOptions } from '@maroonedsoftware/koa';
import { BackupJsonParser } from './backup.json.parser.js';
import { scrubProcessEnv } from './scrub.process.env.js';
import { DeadairLogger } from '#src/logging/deadair.logger.js';
import { RotatingLogStore } from '#src/logging/rotating.log.store.js';
import { setLogStore } from '#src/logging/log.store.js';
import { setTraceRoot } from '#modules/shared/trace.spans.js';
import { requiredNumber } from '#modules/shared/setting.numbers.js';

/** The most the whole shutdown may take, from the signal to the exit. */
export const SHUTDOWN_BUDGET_MS = 30_000;

export const setupServer = async () => {
    const serverBuilder = new ServerKitServerBuilder();

    Settings.defaultZone = 'utc';

    // The process environment, snapshotted once and shared by both builds below. One instance
    // rather than two, because the snapshot is taken when it is constructed and `scrubProcessEnv`
    // runs after both: a second one built later would be built out of an environment with the
    // secrets already removed from it.
    const environment = new AppConfigSourceEnv({ groupSeparator: '__' });

    // The boot config: environment only, and the only one available until there is somewhere to
    // write logs. Everything read off it here is infrastructure the app needs BEFORE it can reach
    // a database — where to log, and how to connect — which is exactly the line between what
    // belongs in the environment and what belongs in `deadair.settings`.
    //
    // Both layers are here because there are two ways to set one of these: a `.env` file, which is
    // how a developer does it, and the process environment, which is the only way a container can.
    // The environment wins, on the ordinary rule that the more specific and more recent statement
    // of a value is the one meant.
    const boot = await new AppConfigBuilder()
        .addSource(new AppConfigSourceDotenv(undefined, { groupSeparator: '__' }))
        .addSource(environment)
        .addResolver(new AppConfigResolverEnv())
        .buildSnapshot();

    // Read through `requiredNumber`, so a present-but-malformed value (`LOG_MAX_BYTES=2MB`) stops
    // the process here, naming the variable and what it was set to.
    //
    // These arrive as STRINGS however numeric they look — every AppConfig layer holds text — and
    // the typing hides it, because the default widens the return to `number`. Passed straight
    // through, `'2MB'` became the size `'2MBB'`, `createStream` threw on the first append, and
    // `append`'s never-throw wrapper turned that into one `console.warn` per line: a server that
    // looked healthy with an empty logs directory, which is the outcome this comment has always
    // said must not happen. It pointed at a `log.env.ts` that was never written.
    const logStore = new RotatingLogStore({
        root: boot.get('LOGS_DIR', './logs'),
        maxBytes: requiredNumber(boot, 'LOG_MAX_BYTES', 2 * 1024 * 1024),
        maxFiles: requiredNumber(boot, 'LOG_MAX_FILES', 3),
        maxValueChars: requiredNumber(boot, 'LOG_MAX_VALUE_CHARS', 512),
        maxLineBytes: requiredNumber(boot, 'LOG_MAX_LINE_BYTES', 8 * 1024),
    });
    setLogStore(logStore);
    // Same root, and set at the same moment for the same reason: `PluginInvoker` records spans and
    // is a singleton with no config, so the path cannot be injected and must not be read from
    // `process.env` — `scrubProcessEnv()` empties that later in this function.
    setTraceRoot(String(boot.get('LOGS_DIR', './logs')));

    const logger = new DeadairLogger(new ConsoleLogger(), logStore);

    // The real config: the same environment layer, plus `deadair.settings` on top of it, held in a
    // store that rebuilds itself whenever that table changes. The settings source is added second
    // because later sources win, though in practice nothing collides — env keys are
    // SCREAMING_SNAKE and settings keys are dotted.
    //
    // The dotenv source is loaded a second time here rather than being carried over from `boot`,
    // which is one more read of a file already on disk and buys the honest ordering above: the log
    // store needs config to know where to write, and the settings source needs a logger to report
    // a settings table that does not exist yet.
    const configStore = await new AppConfigBuilder()
        .addSource(new AppConfigSourceDotenv(undefined, { groupSeparator: '__' }))
        .addSource(environment)
        .addSource(settingsConfigSource(boot, logger))
        .addResolver(new AppConfigResolverEnv())
        .buildStore(logger);
    setConfigStore(configStore);

    // Module setups read from the config, not from `process.env`, so it is safe to scrub secret
    // values out of the process environment here. See scrub.process.env.ts for what this does and
    // does not buy. It happens after both builds above deliberately: the settings source holds the
    // database credentials it was handed as resolved literals, so it survives this, but a source
    // still resolving `${env:…}` on reload would not.
    scrubProcessEnv();

    // A LIVE view, not a snapshot: every read delegates to whatever the store currently holds, so
    // everything the container hands an `AppConfig` to sees a settings change without re-resolving
    // anything. That is what makes a setting readable from a singleton with no DI scope, which the
    // playout transport ticking every couple of seconds does not have.
    // Global rather than a `+json` subtype for the one route that needs it (persona import): a
    // subtype needs the `.ck`, the codegen and the SDK client to agree on a content type
    // ContractKit may not emit, which is a lot of machinery for one route's body size. 16 MB is a
    // quarter of nginx's 64 MB (docker/nginx.conf) and far above any persona file, so raising the
    // default costs nothing for the routes that stay small. The backup import is the one exception:
    // it takes a whole station at once, so `BackupJsonParser` gives its two routes nginx's own limit
    // and leaves this one on everything else.
    //
    // Built on the kit's own default JSON options rather than a bare `new JsonParserOptions()`, so
    // the bigint reviver `defaultParserMappings.json` already carries stays in force: only `limit`
    // changes.
    const jsonParserOptions = Object.assign(new JsonParserOptions(), defaultParserMappings.json!.options!.instance as JsonParserOptions, {
        limit: '16mb',
    });
    await serverBuilder.setup(configStore.toLiveConfig(), logger, modules, {
        ...defaultParserMappings,
        json: { parser: BackupJsonParser, options: { id: JsonParserOptions, instance: jsonParserOptions } },
    });
    serverBuilder.setupMiddleware(setupMiddleware).setupRoutes(routers as ServerKitRouterType[]);

    // From `boot` rather than the store: the port is bound once and a settings row could not move
    // it without a restart anyway, so reading it live would only suggest otherwise.
    const port = boot.get('PORT', 3333);

    // `gracefulCrash` turns an `uncaughtException` or `unhandledRejection` into a logged line naming
    // it, exit code 1 and the same orderly close a `SIGTERM` takes, so every module still tears down
    // and the log store flushes the line that says why. Registering a handler suppresses Node's own
    // exit, which is why a rejection without one used to keep the process up rather than restart it.
    // ServerKit installs it when the socket is bound: before that there is nothing to close in order,
    // and a failure in setup rejects the `await` above and exits the process with Node's own report.
    //
    // `shutdownBudgetMs` is the guarantee that the process exits: one limit on the drain and every
    // hook together, with a last-resort `process.exit` behind it. The drain takes up to ServerKit's
    // 10 second grace, which leaves 20 for the hooks; each of those is held to its own 5 seconds by
    // `withBoundedShutdown` (`modules/shared/shutdown.guard.ts`), so one that hangs costs its own
    // teardown rather than every one after it.
    return await serverBuilder.start(port, { gracefulCrash: true, shutdownBudgetMs: SHUTDOWN_BUDGET_MS });
};
