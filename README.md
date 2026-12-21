# SCIM Lab

A browser toolkit for **SCIM 2.0** user provisioning, the protocol identity providers such as Okta, Entra ID and OneLogin use to create, update and deactivate users in SaaS apps.

Three tools on one page:

1. **Validate** a SCIM User resource against the core and enterprise schemas (RFC 7643): required `schemas` and `userName`, boolean `active`, one primary per multi-valued attribute, email format, enterprise extension URIs, read-only attributes on create, plus warnings for common integration pitfalls such as a missing `externalId`.
2. **Map** an HR system record into a SCIM user with a small, declarative field mapping and transforms (`lower`, `trim`, `string`, `activeFromStatus`). The result is validated as you type.
3. **Build a PATCH** request (RFC 7644 `PatchOp`) from a before and after version of a user, with `add`, `replace` and `remove` operations, including enterprise extension paths.

## Why

Most provisioning bugs come from small payload mistakes that the IdP rejects quietly or that an app accepts and mishandles: two primary emails, a string `"true"`, enterprise fields without the extension URI. SCIM Lab catches those before a customer's IT admin does.

## Run it

Open `index.html` in a browser. No build step, no server, no network calls.

## Test

```bash
npm test
```

Node 18+ (built-in test runner).

## Files

- `core.js` validator, mapper and PatchOp builder (browser or Node)
- `index.html`, `style.css` the UI
- `test/` unit tests

Example data is made up and uses `example.com`.
