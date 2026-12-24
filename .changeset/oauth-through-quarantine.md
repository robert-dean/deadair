---
'@deadair/api': patch
'@deadair/plugin-sdk': patch
---

Spotify can be connected again when the station has already marked it Failed. A Spotify plugin with no account yet was asked for its playlists, failed, and was then blocked from everything, signing in included, so a new station could get stuck before it was ever connected. Connecting now works on a plugin marked Failed for having no account or a refused sign-in, and puts it back to work as soon as the sign-in completes, and a sign-in that expires or is refused no longer takes a working plugin off the station. The same goes for Last.fm and any other plugin you sign in to.
