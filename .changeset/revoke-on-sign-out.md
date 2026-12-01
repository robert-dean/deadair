---
'@deadair/api': minor
---

Signing out of the console now ends the sign-in on the station too, even when the console's hour-long access token has already run out. Before, the browser forgot its tokens and the station kept them valid for up to thirty days. Apps get `POST /auth/revoke`, which ends a sign-in from its refresh token, for the same reason. Installed apps keep signing out exactly as they do today until a release calls it.
