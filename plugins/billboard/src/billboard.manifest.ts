import { type PluginManifest } from '@deadair/plugin-sdk';
import { z } from 'zod';

export const PLUGIN_ID = 'deadair.billboard';
export const PLUGIN_VERSION = '0.0.1';

export const SITE_HOST = 'www.billboard.com';
export const SITE_ROOT = `https://${SITE_HOST}`;

/**
 * One page a second, which is far more than this ever asks for.
 *
 * Billboard publishes no API and no rate, so this is a politeness ceiling rather than a documented
 * limit. A chart is a weekly document and every edition read is cached, so a station asks for a
 * handful of pages a week; the ceiling only matters when a model browses old editions in a burst.
 */
export const RATE_PER_SECOND = 1;

export const BUCKET = 'billboard';

/**
 * How long getting a response may take, headers and redirects included.
 *
 * Generous because a chart page is a whole rendered web page (three to five megabytes) rather than
 * a small JSON answer. Reading the body is bounded separately by the host.
 */
export const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Empty, because there is nothing to configure: no key, no account, no address. The manifest
 * requires a schema, so this is the honest one rather than an absence.
 */
export const configSchema = z.object({});

export type BillboardConfig = z.infer<typeof configSchema>;

export const billboardManifest: PluginManifest = {
    id: PLUGIN_ID,
    name: 'Billboard',
    version: PLUGIN_VERSION,
    capabilities: ['charts'],
    apiVersion: '^1.0.0',
    description: 'The Billboard song charts, read from billboard.com. Needs no account and no API key.',
    homepage: 'https://www.billboard.com/charts/',
    permissions: {
        network: [{ host: SITE_HOST, ratePerSecond: RATE_PER_SECOND, bucket: BUCKET }],
        // Nothing to keep across a restart. Editions are cached in memory, and a cold cache costs
        // one page per chart.
        storage: false,
        oauth: false,
    },
    configFields: [],
    configSchema,
};
