---
title: 'List artist lists'
sidebar_label: 'List artist lists'
sidebar_position: 1
mdx:
    format: 'md'
---

Every list of artists a show can play from, by name, each saying which of its artists the library holds nothing by

**`GET`** `/artist-lists`

:::note
SDK method: `listArtistLists`
Security: authenticated (policy: platform.view)
:::

## Response

`200 OK` — Returns a [ArtistLists](../models/schedule/artist-lists.md) object.
