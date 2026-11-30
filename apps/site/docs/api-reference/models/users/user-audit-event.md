---
title: 'UserAuditEvent'
sidebar_position: 22
mdx:
    format: 'md'
---

> Something an admin did to a person's account

<details>
<summary>Attributes (7)</summary>

| Attribute    | Type              | Required | Description                                            |
| ------------ | ----------------- | -------- | ------------------------------------------------------ |
| `occurredAt` | `string`          | Yes      | When                                                   |
| `action`     | `UserAuditAction` | Yes      | What was done                                          |
| `actorId`    | `string`          | No       | The admin who did it. Absent once that account is gone |
| `actorEmail` | `string`          | No       | The admin's address, when they have one                |
| `fromRole`   | `PlatformRole`    | No       | For a role change, the role they held before           |
| `toRole`     | `PlatformRole`    | No       | For a role change, the role they were given            |
| `ip`         | `string`          | No       | The address the admin's request came from              |

</details>
