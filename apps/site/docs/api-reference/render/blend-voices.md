---
title: 'Blend voices'
sidebar_label: 'Blend voices'
sidebar_position: 15
mdx:
    format: 'md'
---

Makes a voice on the speech server from a blend of voices it already has

**`POST`** `/voices/blends`

:::note
SDK method: `blendVoices`
Security: authenticated (policy: platform.manage)
:::

## Request body (`application/json`)

Accepts a [VoiceBlendRequest](../models/render/voice-blend-request.md) object.

## Response

`201 Created` — Returns a [VoiceMade](../models/render/voice-made.md) object.

`400 Bad Request`

`404 Not Found`

`502`
