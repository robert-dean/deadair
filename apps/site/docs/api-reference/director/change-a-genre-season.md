---
title: 'Change a genre season'
sidebar_label: 'Change a genre season'
sidebar_position: 46
mdx:
    format: 'md'
---

Replaces a season

**`PUT`** `/rules/seasons/{id}`

:::note
SDK method: `changeAGenreSeason`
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

Accepts a [GenreSeason](../models/director/genre-season.md) object.

## Response

`200 OK` — Returns a [GenreSeasonList](../models/director/genre-season-list.md) object.

`404 Not Found`
