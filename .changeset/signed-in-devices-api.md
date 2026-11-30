---
'@deadair/api': minor
---

Anybody signed in can now see every device their account is signed in on, sign one of them out, or sign out everywhere but the device they are on (`GET /auth/sessions`, `DELETE /auth/sessions/{sessionToken}`, `POST /auth/sessions/sign-out-others`). Only your own sessions are listed or ended: a session that belongs to somebody else answers as though it did not exist.
