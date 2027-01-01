---
title: 'Change an artist list'
sidebar_label: 'Change an artist list'
sidebar_position: 4
mdx:
    format: 'md'
---

Replaces a list's name and everyone on it. A show using it plays from the new one from its next refill

**`PUT`** `/artist-lists/{id}`

:::note
SDK method: `changeAnArtistList`
Security: authenticated (policy: platform.manage)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute | Type     | Required | Description     |
| --------- | -------- | -------- | --------------- |
| `id`      | `string` | Yes      | Path parameter. |

</details>

## Request body (`application/json`)

Accepts a [ArtistList](../models/schedule/artist-list.md) object.

## Response

`200 OK` — Returns a [ArtistLists](../models/schedule/artist-lists.md) object.

`404 Not Found`

`409 Conflict`
