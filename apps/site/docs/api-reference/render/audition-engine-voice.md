---
title: 'Audition engine voice'
sidebar_label: 'Audition engine voice'
sidebar_position: 16
mdx:
    format: 'md'
---

Speaks a line in an engine voice, before any station voice is mapped onto it

**`POST`** `/voices/audition`

:::note
SDK method: `auditionEngineVoice`
Security: authenticated (policy: platform.manage)
:::

## Request body (`application/json`)

Accepts a [VoiceAuditionRequest](../models/render/voice-audition-request.md) object.

## Response

`200 OK` `audio/mpeg` — Returns `Blob`.

`200` `audio/wav` — Returns `Blob`.

`200` `audio/ogg` — Returns `Blob`.

`200` `audio/flac` — Returns `Blob`.

`200` `audio/mp4` — Returns `Blob`.

`400 Bad Request`

`404 Not Found`

`502`

`503`
