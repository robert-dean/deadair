---
title: 'Add an artist list'
sidebar_label: 'Add an artist list'
sidebar_position: 2
mdx:
    format: 'md'
---

Adds a list of artists. Nothing plays from it until a show uses it. Refused when another list has the name

**`POST`** `/artist-lists`

:::note
SDK method: `addAnArtistList`
Security: authenticated (policy: platform.manage)
:::

## Request body (`application/json`)

Accepts a [ArtistList](../models/schedule/artist-list.md) object.

## Response

`200 OK` — Returns a [ArtistLists](../models/schedule/artist-lists.md) object.

`409 Conflict`
