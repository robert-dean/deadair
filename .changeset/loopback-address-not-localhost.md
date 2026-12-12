---
'@deadair/api': patch
---

A station whose address is `localhost` now gets a warning from the check-up, because Spotify refuses an authorization that returns there. The same machine written as `127.0.0.1` is accepted, so that is what the installer now suggests when it cannot find the machine's network address, and what the install guides use.
