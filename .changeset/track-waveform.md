---
'@deadair/web': minor
'@deadair/api': minor
'@deadair/plugin-sdk': minor
---

A record's page and the tracks drawer now draw the record's level over time on the measurement card, with its four cue points marked: where it starts sounding, where its intro ends, where its outro begins and where it stops. The shaded intro and outro are the two lengths a blend between records is the shorter of, so the drawing shows why a blend landed where it did, and the dimmed ends are what the station trims. A record measured before this release has no drawing until it is measured again (**Repair…**, then **Forget the measurement**); nothing re-measures the library on its own. The analysis service (now `deadair-analysis/0.4.0`) reports the curve from the same pass as the cue points, an analyzer plugin can report one as the optional `loudnessCurve`, and the same picture is `GET /catalog/tracks/{id}/waveform`, which is not offered over the MCP endpoint.
