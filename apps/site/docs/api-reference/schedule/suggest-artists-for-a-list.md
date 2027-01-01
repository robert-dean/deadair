---
title: 'Suggest artists for a list'
sidebar_label: 'Suggest artists for a list'
sidebar_position: 3
mdx:
    format: 'md'
---

Suggests artists who sound like the ones given, for somebody filling a list. Changes no list: to add one, save the list with them on it

**`POST`** `/artist-lists/suggestions`

:::note
SDK method: `suggestArtistsForAList`
Security: authenticated (policy: platform.manage)
:::

## Request body (`application/json`)

Accepts a [ArtistListSuggestionsInput](../models/schedule/artist-list-suggestions-input.md) object.

## Response

`200 OK` — Returns a [ArtistListSuggestions](../models/schedule/artist-list-suggestions.md) object.
