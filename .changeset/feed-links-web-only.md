---
'@deadair/plugin-sdk': patch
---

`parseFeed` now gives an item a `url`, and a feed a `homeUrl`, only when the feed's link is an absolute `http:` or `https:` address. A `javascript:`, `data:` or relative link is left off. The item's `id` is still taken from the link exactly as the feed wrote it, so no item the station already holds changes identity.
