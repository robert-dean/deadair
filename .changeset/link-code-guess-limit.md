---
'@deadair/api': patch
---

A chat account that sends five wrong `/link` codes within ten minutes is told to wait, and its next attempts are not checked until then. Someone mistyping a code now and then is unaffected, and the account a code belongs to can still use it.
