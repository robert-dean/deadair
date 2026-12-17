---
title: 'Preview station backup import'
sidebar_label: 'Preview station backup import'
sidebar_position: 2
mdx:
    format: 'md'
---

Reads a backup and reports what importing it would add, change, skip and leave out. Keeps nothing

**`POST`** `/backup/import/preview`

:::note
SDK method: `previewStationBackupImport`
Security: authenticated (policy: platform.manage)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute | Type              | Required | Description |
| --------- | ----------------- | -------- | ----------- |
| `include` | `BackupSection[]` | No       |             |

</details>

## Request body (`application/json`)

Accepts a [StationBackup](../models/backup/station-backup.md) object.

## Response

`200 OK` — Returns a [BackupImportReport](../models/backup/backup-import-report.md) object.
