---
title: 'Get track waveform'
sidebar_label: 'Get track waveform'
sidebar_position: 14
mdx:
    format: 'md'
---

A record's loudness over time and its four cue points, for drawing where it is quiet, where it fades and where a blend can land

**`GET`** `/catalog/tracks/{id}/waveform`

:::note
SDK method: `getTrackWaveform`
Security: authenticated (policy: platform.view)
:::

## Attributes

<details>
<summary>Attributes (1)</summary>

| Attribute | Type     | Required | Description     |
| --------- | -------- | -------- | --------------- |
| `id`      | `string` | Yes      | Path parameter. |

</details>

## Response

`200 OK` — Returns a [TrackWaveform](../models/catalog/track-waveform.md) object.
