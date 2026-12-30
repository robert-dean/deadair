---
'@deadair/api': patch
---

Taking a station's own backup back in no longer changes its ratings. Where the library held two copies of one song and you had rated them differently, the import swapped the two ratings, and where you had rated only one, it rated the other the same. A song like that is now left out of the backup, because the file names songs by artist and title and cannot say which copy you meant: rate every copy the same if you want the rating to travel. A backup that names a record more than once now ends on the last rating it gives, and a record it ends up leaving as it was is no longer taken out of the running order.
