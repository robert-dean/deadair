---
'@deadair/api': patch
---

When a plugin reaches an address it found in data (a link in a feed item or a search result), the station now also refuses reserved and multicast addresses (192.0.0.0/24, 198.18.0.0/15, 224.0.0.0 and above, and IPv6 multicast), as it already refused private ones. Servers and speakers the operator configured or the station discovered are not affected.
