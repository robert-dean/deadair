---
'@deadair/android': patch
---

Signing out now ends the sign-in on the station as well as on this device, even when the app has not talked to the station for a while. Before, an app that signed out with an expired token forgot its own copy and left the sign-in valid on the station for up to thirty days.
