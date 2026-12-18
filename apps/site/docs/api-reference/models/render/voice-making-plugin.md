---
title: 'VoiceMakingPlugin'
sidebar_position: 57
mdx:
    format: 'md'
---

> One speech plugin, and what it can make

<details>
<summary>Attributes (4)</summary>

| Attribute  | Type                  | Required | Description                                      |
| ---------- | --------------------- | -------- | ------------------------------------------------ |
| `pluginId` | `string`              | Yes      |                                                  |
| `name`     | `string`              | Yes      | The plugin's own name, for the console           |
| `speaking` | `boolean`             | Yes      | Whether it is the plugin the station speaks with |
| `engines`  | `VoiceMakingEngine[]` | Yes      | Empty when its server can make nothing right now |

</details>
