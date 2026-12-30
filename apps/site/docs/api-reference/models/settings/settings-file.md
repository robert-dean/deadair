---
title: 'SettingsFile'
sidebar_position: 9
mdx:
    format: 'md'
---

> The station's settings as a file, to keep or to take to another station. Holds what an operator set
> and nothing the station worked out. A credential never travels in one: the file names which were
> set where it came from, so an import can say which to enter again. Nor do the settings that decide
> who can sign in, the mail server and the public URL among them, nor the telemetry collector with its
> headers: an import leaves those as they are

<details>
<summary>Attributes (4)</summary>

| Attribute | Type                      | Required | Description                                                                                                                                                                                                                 |
| --------- | ------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`  | `'deadair.settings'`      | Yes      | Says the file is a settings file                                                                                                                                                                                            |
| `version` | `number`                  | Yes      | The version of the document's shape. This station reads version 1                                                                                                                                                           |
| `values`  | `Record<string, unknown>` | Yes      | Every setting that was set, as the settings page reads it, keyed by the setting's key. A setting left at its default is absent, and so are the sign-in and mail server settings, the public URL and the telemetry collector |
| `secrets` | `string[]`                | Yes      | The keys of the credentials that were set, never their values                                                                                                                                                               |

</details>
