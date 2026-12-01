---
title: 'End my session'
sidebar_label: 'End my session'
sidebar_position: 22
mdx:
    format: 'md'
---

Sign out one of the caller's own devices. A session that is not the caller's answers 404, as one that does not exist does

**`DELETE`** `/auth/sessions/{sessionToken}`

:::note
SDK method: `endMySession`
Security: authenticated (policy: platform.view)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute      | Type     | Required | Description     |
| -------------- | -------- | -------- | --------------- |
| `sessionToken` | `string` | Yes      | Path parameter. |

</details>

## Response

`204 No Content`
