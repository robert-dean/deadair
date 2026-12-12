---
title: 'Remove a genre season'
sidebar_label: 'Remove a genre season'
sidebar_position: 48
mdx:
    format: 'md'
---

Removes a season

**`DELETE`** `/rules/seasons/{id}`

:::note
SDK method: `removeAGenreSeason`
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

`200 OK` — Returns a [GenreSeasonList](../models/director/genre-season-list.md) object.

`404 Not Found`
