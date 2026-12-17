---
title: 'RatingsFile'
sidebar_position: 50
mdx:
    format: 'md'
---

> What the operator has said about the records, as a file to keep or to take to another station. Each
> opinion names its record by artist and title rather than by any id, because the receiving station
> reads its own library and gives every record its own ids. `neutral` is never in one: it is no opinion

<details>
<summary>Attributes (5)</summary>

| Attribute | Type                | Required | Description                                                       |
| --------- | ------------------- | -------- | ----------------------------------------------------------------- |
| `format`  | `'deadair.ratings'` | Yes      | Says the file is a ratings file                                   |
| `version` | `number`            | Yes      | The version of the document's shape. This station reads version 1 |
| `artists` | `RatedArtist[]`     | Yes      |                                                                   |
| `albums`  | `RatedAlbum[]`      | Yes      |                                                                   |
| `tracks`  | `RatedTrack[]`      | Yes      |                                                                   |

</details>
