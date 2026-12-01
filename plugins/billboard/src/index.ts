import { definePlugin } from '@deadair/plugin-sdk';
import { BillboardPlugin, billboardManifest } from './billboard.plugin.js';

export { BillboardPlugin, billboardManifest };

export default definePlugin(billboardManifest, () => new BillboardPlugin());
