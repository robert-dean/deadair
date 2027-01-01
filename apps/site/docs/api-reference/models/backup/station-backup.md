---
title: 'StationBackup'
sidebar_position: 2
mdx:
    format: 'md'
---

> What an operator has written on this station, as one file to keep or to take to another station. Each part is the file that part exports on its own, so a part copied out of a backup imports there too. Records, history, sign-ins, the running order and the value of any credential are never in it

<details>
<summary>Attributes (17)</summary>

| Attribute     | Type               | Required | Description                                                                                        |
| ------------- | ------------------ | -------- | -------------------------------------------------------------------------------------------------- |
| `format`      | `'deadair.backup'` | Yes      | Says the file is a station backup                                                                  |
| `version`     | `number`           | Yes      | The version of the document's shape. This station reads version 1                                  |
| `takenAt`     | `string`           | Yes      | When it was exported, ISO-8601                                                                     |
| `station`     | `string`           | No       | The station it was taken from. Provenance only: an import writes into whichever station it runs on |
| `settings`    | `SettingsFile`     | No       | The station's settings, with its credentials named and never carried                               |
| `plugins`     | `PluginsFile`      | No       | How each plugin is set up, with its credentials named and never carried                            |
| `ratings`     | `RatingsFile`      | No       | What the operator has said about artists, albums and songs, by name                                |
| `lexicon`     | `LexiconFile`      | No       | The names the station says differently from how they are written                                   |
| `soundboards` | `SoundboardFile`   | No       | The soundboards' racks and which sounds are on each. The sounds themselves are not in it           |
| `personas`    | `PersonaFile`      | No       | The characters, with their stories                                                                 |
| `playlists`   | `PlaylistFile[]`   | No       | The station's own playlists, one file each                                                         |
| `breakKinds`  | `BreakKindFile`    | No       | The kinds of break the operator wrote                                                              |
| `topics`      | `TopicPack`        | No       | What breaks can be about: news categories, places, shows and series                                |
| `clock`       | `ClockPack`        | No       | The format clock                                                                                   |
| `artistLists` | `ArtistListPack`   | No       | The lists of artists shows play from                                                               |
| `schedule`    | `SchedulePack`     | No       | The shows on the schedule, each naming its artist lists by name                                    |
| `occasions`   | `OccasionPack`     | No       | The days the station marks                                                                         |

</details>
