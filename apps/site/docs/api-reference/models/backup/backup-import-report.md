---
title: 'BackupImportReport'
sidebar_position: 4
mdx:
    format: 'md'
---

> What a backup does to this station. The preview runs the import itself and then undoes it, so what the preview says is what the import does

<details>
<summary>Attributes (4)</summary>

| Attribute  | Type                    | Required | Description                                                                                                |
| ---------- | ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `written`  | `boolean`               | Yes      | Whether anything was kept. False on a preview. _read-only_                                                 |
| `station`  | `string`                | No       | The station the file says it was taken from. _read-only_                                                   |
| `takenAt`  | `string`                | Yes      | When the file says it was taken. _read-only_                                                               |
| `sections` | `BackupSectionReport[]` | Yes      | One per part the file carries and the import was asked to take, in the order they are written. _read-only_ |

</details>
