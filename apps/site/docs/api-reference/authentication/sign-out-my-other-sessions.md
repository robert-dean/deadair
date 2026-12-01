---
title: 'Sign out my other sessions'
sidebar_label: 'Sign out my other sessions'
sidebar_position: 21
mdx:
    format: 'md'
---

Sign out every device the caller is signed in on except this one

**`POST`** `/auth/sessions/sign-out-others`

:::note
SDK method: `signOutMyOtherSessions`
Security: authenticated (policy: platform.view)
:::

## Response

`200 OK` — Returns a [SessionsEnded](../models/authentication/sessions-ended.md) object.
