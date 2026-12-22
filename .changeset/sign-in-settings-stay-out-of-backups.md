---
'@deadair/api': patch
'@deadair/web': patch
---

Importing a backup no longer changes who can sign in to your station. A backup from somebody else could add their own identity provider, or point the station at their mail server, and use it to sign in as you. The identity providers, the list of who may join through one, the other sign-in settings and the mail server are now left as they are whatever the file holds, and the preview names each one it left alone. New backups leave them out too, so when you move to another station, set up sign-in and mail there by hand. Older backups still import everything else.
