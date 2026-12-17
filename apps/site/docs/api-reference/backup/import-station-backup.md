---
title: 'Import station backup'
sidebar_label: 'Import station backup'
sidebar_position: 3
mdx:
    format: 'md'
---

Merges a backup into this station: adds what is new, leaves what is here alone, and answers with what it did. All or nothing

**`POST`** `/backup/import`

:::note
SDK method: `importStationBackup`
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
