---
title: 'LexiconFileSubject'
sidebar_position: 49
mdx:
    format: 'md'
---

> The record a lexicon entry was noticed on, named rather than numbered

<details>
<summary>Attributes (3)</summary>

| Attribute | Type                             | Required | Description                                           |
| --------- | -------------------------------- | -------- | ----------------------------------------------------- |
| `kind`    | `'track' \| 'album' \| 'artist'` | Yes      |                                                       |
| `artist`  | `string`                         | Yes      | The artist, or the artist of the album or song        |
| `name`    | `string`                         | No       | The album's or the song's title. Absent for an artist |

</details>
