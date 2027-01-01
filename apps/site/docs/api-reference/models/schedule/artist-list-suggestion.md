---
title: 'ArtistListSuggestion'
sidebar_position: 6
mdx:
    format: 'md'
---

> An artist who sounds like some of the ones given

<details>
<summary>Attributes (3)</summary>

| Attribute | Type       | Required | Description                                                                                                                   |
| --------- | ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `name`    | `string`   | Yes      |                                                                                                                               |
| `held`    | `boolean`  | Yes      | Whether the library holds a record by them. One it does not plays only while the station may play records it does not own yet |
| `like`    | `string[]` | Yes      | Which of the artists given led to them                                                                                        |

</details>
