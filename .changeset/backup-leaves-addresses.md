---
'@deadair/api': patch
'@deadair/web': patch
---

Importing a backup no longer changes your station's public URL or its telemetry collector. Passkeys are accepted at the public URL, and the collector is sent your station's metrics and traces, so neither should come from a file somebody else may have made. Both are now left as they are whatever the file holds, and the preview names each one with the reason. New backups leave them out too, along with the collector's headers, so when you move to another station, enter them there by hand. Older backups still import everything else.
