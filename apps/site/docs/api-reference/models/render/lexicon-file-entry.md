---
title: 'LexiconFileEntry'
sidebar_position: 48
mdx:
    format: 'md'
---

> One name the station says differently, as a file carries it: no id, and its record by name rather than by id

<details>
<summary>Attributes (7)</summary>

| Attribute     | Type                     | Required | Description                                                                                           |
| ------------- | ------------------------ | -------- | ----------------------------------------------------------------------------------------------------- |
| `written`     | `string`                 | Yes      | What appears in a script                                                                              |
| `spoken`      | `string`                 | Yes      | What the engine is handed instead. Empty drops the words                                              |
| `state`       | `'active' \| 'rejected'` | Yes      | Said, or turned down. An import adds a said one as a proposal, so it says nothing here until accepted |
| `origin`      | `'operator' \| 'gloss'`  | Yes      | Who says so                                                                                           |
| `sourceUrl`   | `string`                 | No       | The article, for one an operator did not type                                                         |
| `sourceQuote` | `string`                 | No       | The sentence in the article that says so                                                              |
| `subject`     | `LexiconFileSubject`     | No       | The record the article was about, when there was one                                                  |

</details>
