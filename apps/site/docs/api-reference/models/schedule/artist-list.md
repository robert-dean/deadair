---
title: 'ArtistList'
sidebar_position: 1
mdx:
    format: 'md'
---

> A named list of artists a show can play from, beside its brief or in place of one. Shared: one list can be used by any number of shows, and a change to it reaches them all

<details>
<summary>Attributes (5)</summary>

| Attribute | Type               | Required | Description                                                                                                                                                |
| --------- | ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`      | `string`           | Yes      | _read-only_                                                                                                                                                |
| `name`    | `string`           | Yes      | What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name                                              |
| `artists` | `string[]`         | Yes      | Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents                                        |
| `shows`   | `ArtistListShow[]` | Yes      | The schedule slots that play from it, by when they start. _read-only_                                                                                      |
| `notHeld` | `string[]`         | Yes      | Which of them the library holds no record by. Their records come from the music providers, so one the providers do not know either never airs. _read-only_ |

</details>
