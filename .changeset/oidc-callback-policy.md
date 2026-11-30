---
'@deadair/api': patch
---

The page the station shows for a moment after signing in through Google, Authelia or another identity provider now goes out with a content security policy that lets only its own redirect run. It used to have none, because it is served by the station's API rather than alongside the console.
