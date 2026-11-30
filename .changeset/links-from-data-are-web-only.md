---
'@deadair/web': patch
---

Links the console draws from data it was handed (a news story's page, the source a fact or a pronunciation came from, a podcast episode's page, a release, a plugin's sign-in page) are now links only when they are ordinary web addresses. Anything else shows as plain text. A feed that writes a script or a relative path as an item's link no longer becomes a link in the console, and the station keeps recognising that item as the same one it already has.
