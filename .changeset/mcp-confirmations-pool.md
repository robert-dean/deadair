---
'@deadair/api': patch
---

Questions the station asks through a connected app, before it deletes or stops something, can no longer use up its database connections and stall everything else while they wait. The station holds at most a third of its connections for open questions (three, by default) and refuses another with a message saying so, changing nothing. It also stops waiting as soon as the app disconnects or cancels, rather than holding on for the full two minutes.
