---
'@deadair/api': patch
---

On the `full` image, the bundled database no longer uses a known password, and the station no longer runs its requests as the database's owner. A new install makes its own database password on its first boot and keeps it in `secrets/DATABASE_PASSWORD` under your data directory, beside the station's other keys, so back that directory up as before. On every start the station also gives its built-in `app_user` role a login and uses it for everything it does while running, which means a request cannot change the schema; migrations still run as the owner. An existing station needs nothing from you: it moves to `app_user` on its first start after this update and keeps the `deadair` password its database was created with. If the station cannot set up `app_user` it carries on as the owner, as before, and says why in the log.
