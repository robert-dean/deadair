---
title: 'List genre seasons'
sidebar_label: 'List genre seasons'
sidebar_position: 45
mdx:
    format: 'md'
---

Every season on this station, oldest first, each saying whether it leans the station today

**`GET`** `/rules/seasons`

:::note
SDK method: `listGenreSeasons`
Security: authenticated (policy: platform.view)
:::

## Response

`200 OK` — Returns a [GenreSeasonList](../models/director/genre-season-list.md) object.
