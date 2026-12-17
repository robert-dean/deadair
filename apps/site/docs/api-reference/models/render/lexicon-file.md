---
title: 'LexiconFile'
sidebar_position: 47
mdx:
    format: 'md'
---

> The station's lexicon as a file, to keep or to take to another station. Holds what an operator wrote,
> accepted or turned down, and never a proposal nobody has decided on

<details>
<summary>Attributes (3)</summary>

| Attribute | Type                 | Required | Description                                                       |
| --------- | -------------------- | -------- | ----------------------------------------------------------------- |
| `format`  | `'deadair.lexicon'`  | Yes      | Says the file is a lexicon                                        |
| `version` | `number`             | Yes      | The version of the document's shape. This station reads version 1 |
| `entries` | `LexiconFileEntry[]` | Yes      |                                                                   |

</details>
