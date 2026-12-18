---
title: 'Upload voice clip'
sidebar_label: 'Upload voice clip'
sidebar_position: 14
mdx:
    format: 'md'
---

Makes a voice on the speech server from a clip or voicepack uploaded from the browser

**`POST`** `/voices/clips`

:::note
SDK method: `uploadVoiceClip`
Security: authenticated (policy: platform.manage)
:::

## Request body (`multipart/form-data`)

Accepts a [VoiceClipUpload](../models/render/voice-clip-upload.md) object.

## Response

`201 Created` — Returns a [VoiceMade](../models/render/voice-made.md) object.

`400 Bad Request`

`404 Not Found`

`413`

`415`

`502`
