---
title: 'BackupSectionReport'
sidebar_position: 3
mdx:
    format: 'md'
---

> What importing one part of a backup does here, in the words the console shows

<details>
<summary>Attributes (7)</summary>

| Attribute     | Type            | Required | Description                                                                                                                                                                                                                                           |
| ------------- | --------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `section`     | `BackupSection` | Yes      | _read-only_                                                                                                                                                                                                                                           |
| `adding`      | `string[]`      | Yes      | What it adds, by name, and for one of the station's own settings the value it takes. Everything an import adds that has an off switch arrives switched off. _read-only_                                                                               |
| `changing`    | `string[]`      | Yes      | What it changes that this station already has, by name, and for one of the station's own settings the value it replaces and the one it takes. _read-only_                                                                                             |
| `skipped`     | `string[]`      | Yes      | What this station already has, which it leaves alone. _read-only_                                                                                                                                                                                     |
| `dropped`     | `string[]`      | Yes      | What it cannot use, each with the reason. _read-only_                                                                                                                                                                                                 |
| `notices`     | `string[]`      | Yes      | Anything else to know before importing, in the station's own sentences. _read-only_                                                                                                                                                                   |
| `credentials` | `string[]`      | Yes      | Credentials that were set where the file came from and are not set here, by name, each with the address it would be sent to where there is one and whether the file set that address: enter them again before relying on what needs them. _read-only_ |

</details>
