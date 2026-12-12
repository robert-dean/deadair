---
title: 'Clear the upcoming running order'
sidebar_label: 'Clear the upcoming running order'
sidebar_position: 33
mdx:
    format: 'md'
---

Takes out everything still to come that has not been handed to the player, records and breaks alike, in one edit. What is on air and what the player is already holding are left alone, and so are a listener's request with its dedication, a production, a break somebody asked for (a changeover, a welcome, breaking news), and the record a break the player holds has announced. The station then refills the order as it would any order running short, or ends when the broadcast was set to stop. Refused when there is nothing that could be cleared, and on a show that repeats its order or cannot choose records of its own, where nothing would refill it

**`POST`** `/director/air/clear`

:::note
SDK method: `clearTheUpcomingRunningOrder`
Security: authenticated (policy: platform.manage)
:::

## Response

`200 OK` — Returns a [StationOrder](../models/director/station-order.md) object.
