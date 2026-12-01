---
'@deadair/api': patch
---

A signed-in console or app now holds an access token for an hour rather than thirty days. Sign-ins still last thirty days: every client refreshes the token when it runs out, so nobody is signed out. Apps connected over MCP refresh hourly in the same way. A token that leaks is worth an hour. Party guests keep a token for as long as their pass lasts, and re-entering a code no longer extends a sign-in past its thirty days.
