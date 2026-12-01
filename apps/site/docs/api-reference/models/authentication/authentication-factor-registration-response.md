---
title: 'AuthenticationFactorRegistrationResponse'
sidebar_position: 85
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
