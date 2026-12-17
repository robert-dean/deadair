---
'@deadair/api': minor
---

A blend between two records with a steady beat can now start on the beat. With **Start a blend on the beat** on, under Settings, Rotation (it is off by default), when both records have a tempo the station has measured with confidence and the two are within about two thirds of a percent of each other, the blend starts on a bar line of both and lasts a whole number of bars, so the beats land together instead of flamming. The ending record stops up to a bar earlier and the next starts up to a bar later, always inside the blend the station would have made anyway. Records are not sped up or slowed down to match, so a pair further apart blends as before, and so does any record without the new tempo measurement, which the background re-measure is still filling in.
