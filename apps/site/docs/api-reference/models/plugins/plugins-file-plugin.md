---
title: 'PluginsFilePlugin'
sidebar_position: 35
mdx:
    format: 'md'
---

> One plugin's settings, with its credentials named and never carried

<details>
<summary>Attributes (4)</summary>

| Attribute | Type                      | Required | Description                                                              |
| --------- | ------------------------- | -------- | ------------------------------------------------------------------------ |
| `id`      | `string`                  | Yes      | Which plugin, as it is installed                                         |
| `enabled` | `boolean`                 | Yes      | Whether it was on where the file came from. An import never turns one on |
| `config`  | `Record<string, unknown>` | Yes      | Its settings form without the credentials, as it was saved               |
| `secrets` | `string[]`                | Yes      | The keys of the credentials that were set, never their values            |

</details>
