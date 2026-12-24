---
'@deadair/plugin-spotify': patch
---

Reconnecting Spotify to a different account without disconnecting first no longer leaves the plugin remembering the old one. It could mark the wrong playlists as yours, and went on treating playlists the old account was refused as refused. A routine renewal of the old account's sign-in that was under way at that moment can no longer put the old account back, either. Playback authorization is separate: authorize it again if records should be fetched as the new account too.
