---
title: 'AuthenticationFactorRegistrationResponse'
sidebar_position: 84
mdx:
    format: 'md'
---

```typescript
type AuthenticationFactorRegistrationResponse =
    | PhoneFactorRegistrationResponse
    | PasswordFactorRegistrationResponse
    | EmailFactorRegistrationResponse
    | AuthenticatorFactorRegistrationResponse
    | FidoFactorRegistrationResponse
    | OidcFactorRegistrationResponse;
```
