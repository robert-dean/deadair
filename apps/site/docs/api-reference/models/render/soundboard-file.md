---
title: 'SoundboardFile'
sidebar_position: 50
mdx:
    format: 'md'
---

> The station's soundboards as a file: each rack and which sounds are on it, to keep or to take to
> another station. The sounds themselves are audio files and are not in it; a sound is named by the
> directory it came from and its name, which is how the station that receives it finds its own copy

<details>
<summary>Attributes (3)</summary>

| Attribute | Type                    | Required | Description                                                       |
| --------- | ----------------------- | -------- | ----------------------------------------------------------------- |
| `format`  | `'deadair.soundboards'` | Yes      | Says the file is a soundboards file                               |
| `version` | `number`                | Yes      | The version of the document's shape. This station reads version 1 |
| `sets`    | `SoundboardFileSet[]`   | Yes      |                                                                   |

</details>
