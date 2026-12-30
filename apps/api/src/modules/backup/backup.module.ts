import { Registry } from 'injectkit';
import { ServerKitModule } from '@maroonedsoftware/koa';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { BackupDryRun } from './backup.dry.run.js';
import { BackupGate } from './backup.gate.js';
import { BackupService } from './backup.service.js';

/**
 * The station as one file: everything an operator wrote, exported together and merged back in.
 *
 * A module of its own rather than a corner of settings, because it reaches nearly every part of the
 * station that holds something an operator wrote, each through that part's own service. It owns no
 * table, no loop and nothing that needs shutting down. See `docs/internals/backup.md`.
 */
export const BackupModule: ServerKitModule = {
    name: 'Backup',
    setup: async (registry: Registry, _: AppConfig) => {
        // A singleton, because it is what one request says to the next.
        registry.register(BackupGate).useClass(BackupGate).asSingleton();
        // Scoped, both: the dry run holds the request's transaction and its `AfterCommit`, and the
        // service resolves the scoped services of every part it carries.
        registry.register(BackupDryRun).useClass(BackupDryRun).asScoped();
        registry.register(BackupService).useClass(BackupService).asScoped();
    },
};
