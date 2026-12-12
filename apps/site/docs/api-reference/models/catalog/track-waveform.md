---
title: 'TrackWaveform'
sidebar_position: 11
mdx:
    format: 'md'
---

> A record's level over time and the four cue points the station blends with, for drawing together.
> Every time is milliseconds from the start of the file. Only a whole, current measurement answers;
> anything else is the empty answer, which draws nothing.

<details>
<summary>Attributes (7)</summary>

| Attribute      | Type       | Required | Description                                                                                                                                                           |
| -------------- | ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trackId`      | `string`   | Yes      | _read-only_                                                                                                                                                           |
| `cueInMs`      | `number`   | No       | Where the record starts sounding. Absent with no trusted measurement. _read-only_                                                                                     |
| `introEndMs`   | `number`   | No       | Where the intro gives way to the body of the record: the latest an incoming blend can finish. _read-only_                                                             |
| `outroStartMs` | `number`   | No       | Where the ending begins: the earliest an outgoing blend can start. _read-only_                                                                                        |
| `cueOutMs`     | `number`   | No       | Where the record stops sounding. _read-only_                                                                                                                          |
| `levels`       | `number[]` | No       | The record's loudness in equal slices of the whole file, in whole dBFS from -60 (silence) to 0. Absent for a record measured before the station kept one. _read-only_ |
| `spanMs`       | `number`   | No       | The length of file the slices divide, so slice i starts at i * spanMs / levels.length. Present whenever levels is. _read-only_                                        |

</details>
