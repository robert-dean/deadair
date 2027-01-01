---
title: 'ArtistListPack'
sidebar_position: 4
mdx:
    format: 'md'
---

> The artist lists as one file, as a station backup carries them. Which shows use each one is in the schedule's own file, by name

<details>
<summary>Attributes (4)</summary>

| Attribute | Type                        | Required | Description                                                                                                    |
| --------- | --------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `format`  | `'deadair.artist-lists'`    | Yes      | Says the file holds artist lists                                                                               |
| `version` | `number`                    | Yes      | The version of the document's shape. This station reads version 1                                              |
| `name`    | `string`                    | Yes      | What the file is, as whoever made it would describe it                                                         |
| `lists`   | `Record<string, unknown>[]` | Yes      | Each with a `name` and its `artists`. One that cannot be read is left out and reported, and the rest are taken |

</details>
