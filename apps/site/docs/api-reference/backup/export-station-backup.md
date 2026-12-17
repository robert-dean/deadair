---
title: 'Export station backup'
sidebar_label: 'Export station backup'
sidebar_position: 1
mdx:
    format: 'md'
---

Everything an operator wrote on this station, as one file

**`GET`** `/backup/export`

:::note
SDK method: `exportStationBackup`
Security: authenticated (policy: platform.manage)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute | Type              | Required | Description |
| --------- | ----------------- | -------- | ----------- |
| `include` | `BackupSection[]` | No       |             |

</details>

## Response

`200 OK` — Returns a [StationBackup](../models/backup/station-backup.md) object.

Response headers:

| Header                | Type     | Description |
| --------------------- | -------- | ----------- |
| `Content-Disposition` | `string` |             |
