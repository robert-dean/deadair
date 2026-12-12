---
title: 'Add a genre season'
sidebar_label: 'Add a genre season'
sidebar_position: 46
mdx:
    format: 'md'
---

Adds a season. It leans the station from the next record chosen on one of its days

**`POST`** `/rules/seasons`

:::note
SDK method: `addAGenreSeason`
Security: authenticated (policy: platform.manage)
:::

## Request body (`application/json`)

Accepts a [GenreSeason](../models/director/genre-season.md) object.

## Response

`200 OK` — Returns a [GenreSeasonList](../models/director/genre-season-list.md) object.
