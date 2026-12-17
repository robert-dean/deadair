---
title: 'SettingsFile'
sidebar_position: 9
mdx:
    format: 'md'
---

> The station's settings as a file, to keep or to take to another station. Holds what an operator set
> and nothing the station worked out. A credential never travels in one: the file names which were
> set where it came from, so an import can say which to enter again

<details>
<summary>Attributes (4)</summary>

| Attribute | Type                      | Required | Description                                                                                                                    |
| --------- | ------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `format`  | `'deadair.settings'`      | Yes      | Says the file is a settings file                                                                                               |
| `version` | `number`                  | Yes      | The version of the document's shape. This station reads version 1                                                              |
| `values`  | `Record<string, unknown>` | Yes      | Every setting that was set, as the settings page reads it, keyed by the setting's key. A setting left at its default is absent |
| `secrets` | `string[]`                | Yes      | The keys of the credentials that were set, never their values                                                                  |

</details>
