---
'@deadair/api': patch
---

While apps may connect to the station over OAuth, the station now holds at most 500 apps that registered themselves at once and refuses further registrations past that, with a warning in its log. Claude registers once per connection and an unused registration lapses after ninety days, so a station normally holds a handful. Apps an operator created by hand are not counted.
