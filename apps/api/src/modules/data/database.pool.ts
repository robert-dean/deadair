import type { AppConfig } from '@maroonedsoftware/appconfig';
import { numberOr } from '#modules/shared/setting.numbers.js';

const DEFAULT_POOL_MAX = 10;

/**
 * How many connections the runtime pool may open, `DATABASE_POOL_MAX`. Resolved here because it has two
 * readers that must agree: the pool itself, and `PendingConfirmations`, which keeps the questions the
 * station has open to a share of it. A zero is the default, as `pg` itself reads one.
 */
export const databasePoolMax = (config: AppConfig): number => numberOr(config, 'DATABASE_POOL_MAX', DEFAULT_POOL_MAX) || DEFAULT_POOL_MAX;
