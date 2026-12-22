---
'@deadair/api': patch
'@deadair/plugin-sdk': patch
---

Making a voice from a clip now refuses a file whose content type carries a line break or another control character, and says so, instead of passing it on to the speech server. For plugin authors, `multipartBody` throws on such a `contentType`, and `isMultipartContentType` checks one first. Types with parameters, quoted ones included, work as before.
