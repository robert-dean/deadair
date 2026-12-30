---
'@deadair/web': patch
---

A backup too large to import whole can now be imported in more than one go from the same file. Settings, Backup used to send the whole file whatever was ticked, so a file over 64 MB was refused until you took it again in pieces. Now only the ticked parts are sent and weighed: untick some, import, then tick the rest. The page says which parts are too large, and to bring in characters and playlists before the timetable or together with it, since a show that arrives first loses its host and its playlist. A single part over 64 MB on its own still cannot be imported.
