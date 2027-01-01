---
title: 'ArtistListSuggestions'
sidebar_position: 7
mdx:
    format: 'md'
---

> Artists who sound like the ones given. Whoever the most of them lead to comes first. Nobody already given is among them, and nobody the operator disliked or suspended

<details>
<summary>Attributes (3)</summary>

| Attribute     | Type                     | Required | Description                                                                                                                                                                      |
| ------------- | ------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `suggestions` | `ArtistListSuggestion[]` | Yes      |                                                                                                                                                                                  |
| `unasked`     | `number`                 | Yes      | How many of the artists given nobody has looked up yet, because there was not time, no similarity source could be reached, or no plugin is on. Asking again carries on with them |
| `canAsk`      | `boolean`                | Yes      | Whether a similarity plugin is on. Without one, suggestions come only from what one said before                                                                                  |

</details>
