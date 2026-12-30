# Security

## Signing in

It follows the flow you gave: find the workspace, check the account inside it, second step, session, token. Two points were added.

**The workspace is found without giving anything away.** Your flow needs a `slug`, and the login page has no field for it. The API takes the slug from the body, from `X-Tenant-Slug`, or from the subdomain (`NHI_BASE_DOMAIN`). When none is there, it checks the password first, and only then names the workspaces that this password opens (`409 WORKSPACE_REQUIRED`). Somebody without the password learns nothing, not even that the account exists.

**Passwords are sealed in the browser** (ECDH P-256, HKDF, AES-GCM) on top of HTTPS, so they do not show up in the logs of a proxy.

| Rule | How |
|---|---|
| Same answer for a wrong password, an unknown address and an unknown workspace | "Invalid credentials", same time (a hash is checked either way), same wait after five tries |
| Five wrong tries | locked for 15 minutes; tries are also counted per address of the sender |
| Password hashes | Argon2id; bcrypt hashes you already have still work |
| Second step | one-time codes (TOTP), each works once, with recovery codes; can be made a rule for a workspace |
| Company sign-in | OpenID Connect with PKCE. SAML is not in this version |
| Access token | 15 minutes, HS256; names tenant, schema, role and session |
| Refresh token | only in an `HttpOnly`, `SameSite` cookie, never in a body; works once. If one is used twice, all sessions of that person end |
| No audit entry, no token | both are written in one transaction |

A person who has to set up the second step while signing in gets no recovery codes at that moment. They can make them later under their account, or an administrator can reset the second step.

## Keeping workspaces apart

- Tenant and schema come from the session behind the token, **never** from a header or a parameter of the request. They are read from the registry again within ten seconds, so suspending a workspace or a person works at once. To save a trip to the database, a request that only reads may start its work from what was known a short time ago, while the registry is asked at the same time. No answer leaves before the registry has answered, and if the session, the role or the view has changed, the work is thrown away and done again or refused. Requests that change something, and downloads, always wait for the registry first.
- Every query names the schema and also filters by `tenant_id`. A schema name must match `^[a-z_][a-z0-9_]{0,62}$`, in the service and as a check in the table.
- Values are only ever bound parameters.
- A test makes two workspaces, fills both with the same kinds of rows, and calls every endpoint of one with the token and the ids of the other.

## Roles

| | Administrator | Operator | Analyst | Viewer |
|---|---|---|---|---|
| See everything except leaked secrets, download reports | yes | yes | yes | yes |
| Work on findings, alerts, fixes and threat investigation | yes | | yes | |
| Start reads and checks | yes | | yes | |
| Approve fixes | yes | yes | | |
| Switch checks, keep trusted accounts, see the whole audit log | yes | yes | | |
| Connections, leaked secrets, users | yes | | | |

Nobody approves a fix they wrote. A role the service does not know is treated as a viewer. All of it is in `internal/authz`.

## Secrets of the platforms

- The database holds only where a secret is kept (`env:`, `file:`, `vault:`, `aws-sm:`, `azure-kv:`, `gcp-sm:`), never the secret. A workspace can only name its own: variables begin with `NHI_READER_<WORKSPACE>__`.
- Readers have no function that writes to a platform. One-click fixes are a separate part with a separate access, see below. Secret values they come across are turned into a fingerprint at once.
- Addresses in private networks are refused unless `NHI_PRIVATE_ENDPOINTS=true`. Cloud metadata addresses are always refused, and the check is made on the address that is really connected to.

## What the product may change on your platforms

Nothing, until somebody switches **one-click fixes** on for a connection. Without them a fix is a list of steps that a person carries out.

- One-click fixes use an access of their own, separate from the one that reads. Its variable begins with `NHI_FIXER_<WORKSPACE>__`. The settings of the connection show the smallest rights it needs, ready to copy, and test it without changing anything.
- `internal/fixer` is the only part that changes anything outside. It knows a short list of changes, such as switching a key off or closing a bucket. It cannot run a command, and nobody can add one from the dashboard.
- Nothing runs without a plan. How many people have to approve one is set per connection and risk, and nobody approves a fix of their own.
- It looks before it changes, keeps the state from before (never a secret), looks again, and can take the change back. When the state cannot be stored, nothing is changed.
- Everything is in the audit log, with the number the platform gave to each call. The next read has to prove the fix.
- Example connections have no platform behind them: there the run is played and says so.

## Before going live

- `NHI_PUBLIC_URL` with `https://`, and HTTPS in front of it. The session cookie then travels over HTTPS only. `NHI_INSECURE_COOKIE` stays unset.
- `NHI_TRUSTED_PROXY=true` only behind your own proxy, otherwise senders can invent their address.
- Set `NHI_SEAL_KEY` when more than one copy of the service runs, so that each can open what the other's key sealed.
- Back up the database **and** `NHI_FIELD_KEY`, or `NHI_JWT_SECRET` when the other one is not set. Without the key, second steps have to be set up again.
- The limits on tries per sender are kept in memory, per copy of the service. The lock after five tries is in the database and holds for all.
