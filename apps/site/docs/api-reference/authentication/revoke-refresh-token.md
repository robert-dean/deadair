---
title: 'Revoke refresh token'
sidebar_label: 'Revoke refresh token'
sidebar_position: 18
mdx:
    format: 'md'
---

End the session a refresh token belongs to, and every session refreshed from it. For an app that holds its own refresh token: call it when signing out, alongside /auth/logout. Needs no bearer, since the app's may have expired, and answers 204 whatever the token was, because a token that ends nothing (expired, already revoked, not the station's) is a sign-out that already happened.

**`POST`** `/auth/revoke`

:::note
SDK method: `revokeRefreshToken`
Security: public
:::

## Request body (`application/json`)

Accepts a [RevokeRefreshTokenRequest](../models/authentication/revoke-refresh-token-request.md) object.

## Response

`204 No Content`
