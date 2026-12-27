# Module — Brand accesses (password vault)

> Owner decision of 2026-12-27: each brand keeps the accesses of its external accounts (Instagram, Gmail and others), **including the password**. This adds the second exception to DATA-15 ([../standards/base.md](../standards/base.md)). UI copy is Brazilian Portuguese.

## 1. Scope

A brand page "Acessos" lists the accesses of that brand: service, login, link, notes and, optionally, a password. Recovery codes and second-factor seeds are **not** stored. Nothing of this module is visible in the client portal.

## 2. Permissions

| Action | Allows | Requires | Starting roles |
|---|---|---|---|
| `accesses.view` | See the list of a linked brand, without passwords | `brands.view` | `owner`, `manager` |
| `accesses.manage` | Create, edit and delete accesses; set, replace or remove a password | `accesses.view` | `owner`, `manager` |
| `accesses.reveal` | See or copy one password at a time | `accesses.view` | `owner`, `manager` |

Every operation also requires the brand link (`can_access_brand`). Other roles can receive these actions on the "Roles" screen.

## 3. Rules

1. The password is encrypted **in the server** (AES-256-GCM, the same routine of the channel tokens) with its own key, `ACCESS_VAULT_KEY`. The database holds only the encrypted value.
2. No client role can select the encrypted column. It leaves the database only through `brand_access_reveal`, which checks `accesses.reveal` and records `brand_access.revealed` before returning it.
3. A password is never returned by the list, never logged, never put in audit metadata.
4. Without `ACCESS_VAULT_KEY` the list works, but saving or revealing a password fails with a message.
5. Editing with an empty password field keeps the stored password. "Remover senha" erases it.
6. Deleting an access, or its brand, erases the encrypted value.
7. The screen shows the password only after a request and hides it again after 30 seconds.

## 4. Data and functions

Table `brand_accesses` ([../reference/data-model.md](../reference/data-model.md)). Functions `brand_access_save`, `brand_access_delete`, `brand_access_reveal` ([../reference/functions.md](../reference/functions.md)). Route `/admin/marketing/brands/$brandId/accesses`, menu group "Ajustes da marca".

## 5. Risks accepted

- Whoever controls an account with `accesses.reveal`, or the server together with its key, can read the passwords.
- Losing `ACCESS_VAULT_KEY` makes every stored password unreadable; keep a safe copy.
- Keep the second factor of the external accounts outside this system.

## Implementation status

2026-12-27. Migration `20261231150000_brand_access_vault.sql`; pgTAP `supabase/tests/34_brand_access.test.sql` (and the catalog counts in `01_auth_roles_profiles.test.sql`); `lib/marketing/accesses/`, `components/marketing/accesses/`, route `brands/$brandId/accesses`, menu item "Acessos", `accessVaultKey` in `env.server.ts`.

Ran: `typecheck`, `lint`, `format:check`, `test`, `check:consistency`, `check:docs`, `db:verify` (PGlite). Build not run and e2e not written, by owner decision (resources).

**Pending:** apply the migration to production, set `ACCESS_VAULT_KEY`, deploy. Types come from the offline generator; regenerate with `npm run db:types -- --linked` after applying.

**Not proven:** the screen in a browser (layout, clipboard, keyboard, 360 px), the server functions against a real Supabase, encryption with the real key. There is no rate limit on reveals.
