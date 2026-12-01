---
'@deadair/api': patch
---

Adding an authenticator app or a passkey now starts a fresh sign-in session for the page you added it from, as signing in again with a second factor already did. You stay signed in, and your other devices are not affected. If somebody had copied your session token before you added the second factor, that copy no longer works.
