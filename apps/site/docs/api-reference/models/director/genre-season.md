---
title: 'GenreSeason'
sidebar_position: 46
mdx:
    format: 'md'
---

> A season: a lean toward some genres that comes round by itself every year, on a range of days, such
> as Christmas music from the first of December. It weights the station's choice exactly as a steer
> does and never keeps anything off the air. A steer set by hand wins while it is in force; seasons in
> force at once add their genres together

<details>
<summary>Attributes (8)</summary>

| Attribute    | Type       | Required | Description                                                                                    |
| ------------ | ---------- | -------- | ---------------------------------------------------------------------------------------------- |
| `id`         | `string`   | Yes      | _read-only_                                                                                    |
| `name`       | `string`   | Yes      | What you call it ("Christmas"). Only the console shows it                                      |
| `genres`     | `string[]` | Yes      | What to favour, as genres. A record tagged with any of them, or a kind of one, is preferred    |
| `seasonFrom` | `string`   | Yes      | First day it leans the station, as `MM-DD`. A season starting after it ends wraps the year end |
| `seasonTo`   | `string`   | Yes      | Last day it leans the station, as `MM-DD`                                                      |
| `slotIds`    | `string[]` | No       | Only during these schedule blocks. Absent or empty means every show                            |
| `enabled`    | `boolean`  | Yes      | Off keeps it for next year without it leaning anything. _default: `true`_                      |
| `inForce`    | `boolean`  | Yes      | Whether it leans the station today, on the station's clock, for what is on air. _read-only_    |

</details>
