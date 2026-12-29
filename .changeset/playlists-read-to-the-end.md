---
'@deadair/api': patch
'@deadair/plugin-sdk': patch
'@deadair/plugin-spotify': patch
'@deadair/plugin-ytmusic': patch
'@deadair/mediabrowser': patch
---

Playlists are read to their end. A Spotify playlist with a removed track or a local file among its first fifty was cut short there, and so were the saved tracks; a deleted video on YouTube Music, or a video in a Jellyfin or Emby playlist, did the same. The missing records arrive with the next library sync, and a Spotify playlist that ends on a full page of fifty costs one request less to read. For plugin authors: `listPlaylists` and `getPlaylistTracks` may now answer a `ProviderPage`, which says whether more follow, and a plugin that answers a plain array works as before.
