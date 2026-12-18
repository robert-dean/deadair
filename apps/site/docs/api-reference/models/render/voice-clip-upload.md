---
title: 'VoiceClipUpload'
sidebar_position: 59
mdx:
    format: 'md'
---

> A file to make a voice from

<details>
<summary>Attributes (6)</summary>

| Attribute    | Type     | Required | Description                                                                                                                                       |
| ------------ | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`       | `Blob`   | Yes      | The clip or voicepack. A type the engine listed in `clips.formats`, at most 25 MB                                                                 |
| `pluginId`   | `string` | Yes      | Which speech plugin's server to make it on                                                                                                        |
| `engine`     | `string` | No       | Which engine, on a plugin that holds several                                                                                                      |
| `name`       | `string` | Yes      | What the server keeps it under: letters, digits, `-` and `_`, at most 64. A name the server already holds is replaced or kept, as the server does |
| `label`      | `string` | No       | A friendlier name, where the server keeps one                                                                                                     |
| `transcript` | `string` | No       | The words spoken in the clip, for an engine that clones by continuing from them                                                                   |

</details>
