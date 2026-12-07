---
'@deadair/plugin-spotify': patch
---

When Spotify refuses to share a playlist and the station's track fetcher can't read it either, the error now gives both reasons, Spotify's own words first. Before this, only the fetcher's failure showed (often "holding off after a failed login"), and there was no way to find out why Spotify had refused. Spotify's refusal is also written to the plugin's log at info level, once per playlist, and a station with no track fetcher now reports the refusal every time it reads that playlist, not only the first time.
