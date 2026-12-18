---
title: 'VoiceMakingEngine'
sidebar_position: 56
mdx:
    format: 'md'
---

> What one engine can make a voice from right now

<details>
<summary>Attributes (4)</summary>

| Attribute | Type                | Required | Description                                  |
| --------- | ------------------- | -------- | -------------------------------------------- |
| `engine`  | `string`            | No       | Which engine, on a plugin that holds several |
| `label`   | `string`            | Yes      | What the console calls it                    |
| `clips`   | `VoiceMakingClips`  | No       | Absent when it takes no uploads              |
| `blends`  | `VoiceMakingBlends` | No       | Absent when it cannot blend                  |

</details>
