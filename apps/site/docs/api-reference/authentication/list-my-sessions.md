---
title: 'List my sessions'
sidebar_label: 'List my sessions'
sidebar_position: 19
mdx:
    format: 'md'
---

Every device the caller is signed in on, newest first. The one making this request is marked `isCurrent`

**`GET`** `/auth/sessions`

:::note
SDK method: `listMySessions`
Security: authenticated (policy: platform.view)
:::

## Response

`200 OK` — Returns a [SessionList](../models/authentication/session-list.md) object.
