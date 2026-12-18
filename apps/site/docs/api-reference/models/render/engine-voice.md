---
title: 'EngineVoice'
sidebar_position: 53
mdx:
    format: 'md'
---

> Making a voice on the speech server from the console: a clip or a voicepack uploaded, or a blend of
> voices the engine has. What can be made is the PLUGIN's to say, per engine, because it is whatever
> the server takes. See `docs/internals/render.md` under "Making a voice".

<details>
<summary>Attributes (2)</summary>

| Attribute | Type     | Required | Description                                                                                                                                                      |
| --------- | -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine`  | `string` | No       | A voice in the engine's own terms, as a speech plugin's voices table would hold it<br>Which engine, on a plugin that holds several. Absent on one that holds one |
| `voice`   | `string` | Yes      | The engine's own name for it, or a blend expression such as `af_bella(2)+af_sky(1)`                                                                              |

</details>
