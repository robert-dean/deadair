---
'@deadair/android': patch
'@deadair/desktop': patch
'@deadair/ios': patch
---

Starting a new show from Plan no longer fails when the brief runs past about 200 characters. The app sent the brief as the show's name too, and a name is held to 200; it now leaves the name to the station, which names the show after the brief. Needs a station on this release or later, or the new show is called "The station".
