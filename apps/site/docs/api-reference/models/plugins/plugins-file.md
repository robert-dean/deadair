---
title: 'PluginsFile'
sidebar_position: 34
mdx:
    format: 'md'
---

> How the station's plugins are set up, as a file to keep or to take to another station. Never a
> credential: the file names the ones that were set, so an import can say which to enter again

<details>
<summary>Attributes (3)</summary>

| Attribute | Type                  | Required | Description                                                       |
| --------- | --------------------- | -------- | ----------------------------------------------------------------- |
| `format`  | `'deadair.plugins'`   | Yes      | Says the file is a plugins file                                   |
| `version` | `number`              | Yes      | The version of the document's shape. This station reads version 1 |
| `plugins` | `PluginsFilePlugin[]` | Yes      |                                                                   |

</details>
