---
'@deadair/api': patch
---

The station's audio routes (records, segments, stored audio and archive recordings) now hold an address with a percent-encoded character in it to the same check as any other: a signed link or a signed-in session. Before, encoding one character of the id slipped past the check, so anything that could reach the app directly, without the bundled nginx in front, could fetch a record with no sign-in at all. A station behind the bundled nginx was not exposed, since nginx decodes the address before passing it on.
