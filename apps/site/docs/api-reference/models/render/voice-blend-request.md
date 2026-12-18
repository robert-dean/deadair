---
title: 'VoiceBlendRequest'
sidebar_position: 61
mdx:
    format: 'md'
---

> A blend to make

<details>
<summary>Attributes (5)</summary>

| Attribute  | Type               | Required | Description                                                                                                      |
| ---------- | ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `pluginId` | `string`           | Yes      |                                                                                                                  |
| `engine`   | `string`           | No       |                                                                                                                  |
| `name`     | `string`           | Yes      | What the server keeps it under, where it keeps blends by name. Ignored by an engine whose blend is an expression |
| `label`    | `string`           | No       |                                                                                                                  |
| `parts`    | `VoiceBlendPart[]` | Yes      |                                                                                                                  |

</details>
