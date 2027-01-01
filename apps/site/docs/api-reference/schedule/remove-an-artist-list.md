---
title: 'Remove an artist list'
sidebar_label: 'Remove an artist list'
sidebar_position: 4
mdx:
    format: 'md'
---

Removes a list. A show that used it carries on with its brief and its other lists

**`DELETE`** `/artist-lists/{id}`

:::note
SDK method: `removeAnArtistList`
Security: authenticated (policy: platform.manage)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute | Type     | Required | Description     |
| --------- | -------- | -------- | --------------- |
| `id`      | `string` | Yes      | Path parameter. |

</details>

## Response

`200 OK` — Returns a [ArtistLists](../models/schedule/artist-lists.md) object.

`404 Not Found`
