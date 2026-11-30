---
'@deadair/api': patch
---

The live input (the port a presenter's encoder connects to) no longer accepts a built-in placeholder password on a brand-new station before it has written its own configuration. Until the station has generated the live input's password, the port refuses every encoder.
