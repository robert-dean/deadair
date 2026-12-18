---
title: 'VoiceAuditionRequest'
sidebar_position: 63
mdx:
    format: 'md'
---

> An engine voice to hear before any station voice is mapped onto it

<details>
<summary>Attributes (3)</summary>

| Attribute  | Type          | Required | Description                                            |
| ---------- | ------------- | -------- | ------------------------------------------------------ |
| `pluginId` | `string`      | Yes      |                                                        |
| `voice`    | `EngineVoice` | Yes      |                                                        |
| `text`     | `string`      | No       | What to say. Absent says the station's own sample line |

</details>
