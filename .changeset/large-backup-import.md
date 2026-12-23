---
'@deadair/api': minor
'@deadair/web': minor
---

A backup of a big station can be imported again. The station refused any backup over 16 MB, which a large library's ratings could pass, though it would export one of any size; it now takes backups up to 64 MB. If a backup is larger than that, the console says so when you take it and when you choose it, and how to split it: take it in several files with different parts ticked, and import them one after another. Importing ratings and pronunciations is also much faster: a couple of hundred thousand ratings take seconds rather than most of a minute, and a long pronunciation list no longer takes minutes.
