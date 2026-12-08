---
'@deadair/plugin-lastfm': patch
---

A Last.fm key whose account is not on Last.fm Pro is now reported as a problem with the key rather than as Last.fm being down. Test connection says the account needs Pro, and the plugin stops asking at once and checks again once a day, so it comes back by itself when Pro is renewed instead of being retried every few minutes.
