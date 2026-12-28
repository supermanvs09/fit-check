# API

All paths begin with `/api/v1`. Every answer has the shape of your spec:

```json
{ "success": true, "message": "OK", "data": { } }
{ "success": false, "message": "Says what to do", "error": "ERROR_CODE" }
```

Lists take `page`, `page_size`, `search`, `sort_by`, `sort_order` and the filters of their page, and answer `{ "data": [], "pagination": { "page": 1, "page_size": 25, "total_count": 0, "total_pages": 0 } }`, some with counts for the tabs.

What a request sees is narrowed by the workspace of the token, then by the platforms and connections the person chose at the top of the page (`/settings`), then by the filters in the request. A platform that is not chosen is never mixed in.

## Signing in, without a token

| | Path | |
|---|---|---|
| GET | `/auth/payload-key` | public key that seals the password |
| POST | `/login` or `/auth/login` | `{email, password, slug?, mfa_code?}` gives `{token, …}` and sets the refresh cookie |
| POST | `/refresh` or `/auth/refresh` | a new token from the cookie |
| POST | `/logout` or `/auth/logout` | ends the session |
| GET | `/auth/sso/{slug}`, `/auth/sso-callback` | company sign-in |
| GET | `/health` | for the load balancer |

Codes to handle: `409 WORKSPACE_REQUIRED` (with the list), `401 MFA_REQUIRED` and `401 MFA_SETUP_REQUIRED` (send the same request again with `mfa_code`), `409 SSO_REQUIRED`, `403 ACCOUNT_DISABLED`, `403 TENANT_SUSPENDED`, `429 RATE_LIMITED`.

## You

| | Path | Needs |
|---|---|---|
| GET | `/me` | read |
| POST | `/me/password` | read |
| POST | `/me/mfa/start` | read |
| POST | `/me/mfa/confirm` | read |
| POST | `/me/mfa/stop` | read |
| GET | `/me/sessions` | read |
| DELETE | `/me/sessions/{id}` | read |
| GET | `/settings` | read |
| PUT | `/settings` | read |

## Users and audit

| | Path | Needs |
|---|---|---|
| GET | `/users` | users |
| POST | `/users` | users |
| PATCH | `/users/{id}` | users |
| GET | `/people` | read |
| GET | `/audit` | read |

## Words and filters

| | Path | Needs |
|---|---|---|
| GET | `/meta` | read |
| GET | `/filters` | read |
| GET | `/search` | read |

## Start page

| | Path | Needs |
|---|---|---|
| GET | `/dashboard/overview` | read |
| GET | `/home` | read |
| GET | `/trends` | read |
| GET | `/example` | read |
| POST | `/example` | integrations |
| DELETE | `/example` | integrations |
| POST | `/example/open` | read |
| POST | `/example/close` | read |

`/home` lists what waits for this person in `todo`. `kind` is `plan_review`, `plan_apply`, `alert`, `anomaly` or `leak`, and the most urgent come first, three of each kind. `apps` puts the platforms side by side, the weakest first: `connections`, `trouble`, `identities`, `privileged`, `unowned`, `score`, `open` by severity and `calls` of 14 days. `/trends` gives one line for each of the last 30 days: identities, people, credentials, alerts, score, findings.

`/example` makes a company with made-up data in a schema of its own. Opening it switches only this session. In it `/connections` and `/users` answer `EXAMPLE_WORKSPACE` to a change.

## Inventory

| | Path | Needs |
|---|---|---|
| GET | `/identities` | read |
| GET | `/identities/{id}` | read |
| GET | `/credentials` | read |
| GET | `/credentials/{id}` | read |
| GET | `/roles` | read |
| GET | `/groups` | read |
| GET | `/resources` | read |
| GET | `/records/{id}` | read |
| GET | `/records/{id}/links` | read |
| PUT | `/records/{id}/owner` | write |
| GET | `/graph` | read |
| GET | `/changes` | read |

Lists of identities, people, credentials, roles, resources and changes also carry `counts`, the numbers above the list.

## Posture

| | Path | Needs |
|---|---|---|
| GET | `/posture/overview` | read |
| GET | `/posture/subjects` | read |
| GET | `/posture/checks` | read |
| GET | `/posture/checks/{id}` | read |
| PATCH | `/posture/checks/{id}` | policies |
| GET | `/posture/findings` | read |
| POST | `/posture/findings/actions` | write |
| GET | `/posture/findings/{id}` | read |
| GET | `/posture/scans` | read |
| POST | `/posture/scan` | operate |
| GET | `/trusted` | read |
| PUT | `/trusted` | policies |
| DELETE | `/trusted/{platform}/{id}` | policies |

## Alerts and behaviour

| | Path | Needs |
|---|---|---|
| GET | `/alerts` | read |
| POST | `/alerts/actions` | write |
| POST | `/alerts/seen` | read |
| GET | `/activity` | read |
| GET | `/activity/summary` | read |
| GET | `/behaviour` | read |
| GET | `/behaviour/{id}` | read |
| GET | `/anomalies` | read |
| POST | `/anomalies/actions` | write |
| GET | `/investigations` | read |
| POST | `/investigations` | write |
| GET | `/investigations/{id}` | read |
| PATCH | `/investigations/{id}` | write |
| POST | `/investigations/{id}/subjects` | write |
| POST | `/investigations/{id}/notes` | write |

`/behaviour` answers for each identity what is normal and what is not: `seen` (how many actions, resources, networks and countries it is known for), `fresh` (by kind of anomaly in the last 30 days that nobody called expected: `count` and up to three `names`), `week` (the last 7 days: `peak`, `calls`, `failed`) and `by_hour`.

## Leaked secrets

| | Path | Needs |
|---|---|---|
| GET | `/exposure` | exposure |
| GET | `/exposure/{id}` | exposure |
| POST | `/exposure/actions` | exposure |
| GET | `/repositories` | exposure |
| POST | `/repositories/{id}/history` | exposure |

## Fixes and reports

| | Path | Needs |
|---|---|---|
| GET | `/plans` | read |
| POST | `/plans` | write |
| GET | `/plans/{id}` | read |
| POST | `/plans/{id}/actions` | read |
| GET | `/reports` | read |
| POST | `/reports` | export |
| GET | `/reports/{id}/file` | export |
| DELETE | `/reports/{id}` | write |

## Connections

| | Path | Needs |
|---|---|---|
| GET | `/connections` | read |
| POST | `/connections` | integrations |
| POST | `/connections/check` | integrations |
| GET | `/connections/{id}` | read |
| PATCH | `/connections/{id}` | integrations |
| DELETE | `/connections/{id}` | integrations |
| POST | `/connections/{id}/check` | integrations |
| POST | `/connections/{id}/sync` | operate |

The last column is the right from `internal/authz`; who has it is in [SECURITY.md](SECURITY.md#roles). Approving a fix is an action of `POST /plans/{id}/actions`, which checks each action by itself.

## Compared with the discovery API spec

The twelve endpoints of the spec are here with their paths, parameters, fields and error codes. New are the pages it did not cover: posture, findings, fixes, alerts, behaviour, investigations, leaked secrets, graph, changes, reports, connections and users. Differences are listed at the end of [SCHEMA.md](SCHEMA.md#things-that-did-not-agree-with-each-other).
