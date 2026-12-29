---
'@deadair/api': patch
'@deadair/plugin-sdk': minor
'@deadair/plugin-spotify': patch
---

The library sync no longer reads a Spotify playlist that has not changed. It used to read every page of every playlist every hour, which on a large account came to thousands of requests a day and could use up the Spotify app's whole allowance, leaving the station with nothing it could fetch. Now only the playlists that changed are read, plus everything once a week (your saved and top tracks carry no mark of a change, so those are still read each time), and a sync that is cut short carries on from where it got to instead of starting again. Refresh on the Playlists page still reads everything. A plugin can offer the same for its own playlists by setting `revision` on them.
