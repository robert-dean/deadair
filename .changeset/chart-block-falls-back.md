---
'@deadair/api': patch
---

A show built on a chart now starts when its chart cannot be read. If the chart's plugin was switched off, quarantined or failing, the station used to refuse the changeover every minute and keep the previous show on air for the whole block. It now starts the block from the show's brief, period and host, as it already does for a playlist that cannot be read, and the activity feed says its source could not be read. A chart that was read and has nothing on it (a seasonal chart out of its season) still leaves what is on playing.
