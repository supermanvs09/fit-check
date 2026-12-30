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

## The workspace

| | Path | Needs |
|---|---|---|
| GET | `/workspace` | read |
| PATCH | `/workspace` | users |

`PATCH` takes `name` and `mfa_required`. With `mfa_required` everybody without a second step sets one up at the next sign-in.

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
| GET | `/graph/paths` | read |
| GET | `/changes` | read |
| GET | `/changes/days` | read |
| GET | `/changes/sets` | read |
| GET | `/changes/sets/{id}` | read |

Lists of identities, people, credentials, roles and resources also carry `counts`, the numbers above the list.

`/graph?focus=…` walks `depth` steps (1 to 4) from one object, to what it can reach and to who can act as it. `also` names more starts beside it, separated by commas, and `way=out` leaves out who can act as them: this is how the blast radius asks for all accounts of an incident at once. A node carries how far away it is (`depth`, below zero for who can use it) and, for data, its `sensitivity`.

`/graph/paths` answers up to 24 ways from a weak place to something important, the most dangerous first. A way starts at an open finding or an open incident and follows rights that exist; `steps` are its places, `fix` says what closes it, `planned` that a fix is on its way.

`/changes` lists single changes. `/changes/sets` puts together what is one piece of work: the same change, by the same person, on the same day. Each has an `effect`: `more` or `less` access, `object` (something came or went) or `care` (maintenance). `/changes/sets/{id}` adds before and after, what followed (score, findings) and the fix it belonged to. `/changes/days` counts single changes by day. They take `days`, `on`, `tz` (a time zone, so that a day is the day of the reader), `effect`, `change_type`, `object_class`, `actor`, `object_id` and `sync_run_id`.

## Posture

| | Path | Needs |
|---|---|---|
| GET | `/posture/overview` | read |
| GET | `/posture/subjects` | read |
| GET | `/posture/checks` | read |
| GET | `/posture/checks/{id}` | read |
| PATCH | `/posture/checks/{id}` | policies |
| GET | `/posture/findings` | read |
| GET | `/posture/findings/causes` | read |
| POST | `/posture/findings/actions` | write |
| GET | `/posture/findings/{id}` | read |
| GET | `/posture/scans` | read |
| POST | `/posture/scan` | operate |
| GET | `/trusted` | read |
| PUT | `/trusted` | policies |
| DELETE | `/trusted/{platform}/{id}` | policies |

`/posture/overview` has, among others, `areas`: for each area of posture the open findings by severity, in the chosen platforms. Together they are exactly the open findings.

`/posture/findings/causes` takes the filters of `/posture/findings` and answers one row for each cause, with how many there are (`n`), how many are in a fix already (`planned`), how many are new this week (`fresh`) and how many can be fixed in one click (`quick`). `/posture/findings?cause=…` lists what is behind one.

## Alerts and behaviour

| | Path | Needs |
|---|---|---|
| GET | `/alerts` | read |
| GET | `/alerts/{id}` | read |
| POST | `/alerts/actions` | write |
| POST | `/alerts/seen` | read |
| GET | `/activity` | read |
| GET | `/activity/summary` | read |
| GET | `/behaviour` | read |
| GET | `/behaviour/{id}` | read |
| GET | `/anomalies` | read |
| POST | `/anomalies/actions` | write |
| GET | `/anomalies/identities` | read |
| GET | `/monitor` | read |
| GET | `/assessment/cases` | read |
| POST | `/assessment/cases` | write |
| DELETE | `/assessment/cases/{case}` | write |
| GET | `/assessment/cases/{case}/summary` | read |
| GET | `/assessment/cases/{case}/analysis` | read |
| GET | `/assessment/cases/{case}/findings` | read |
| GET | `/assessment/cases/{case}/findings/{id}` | read |
| GET | `/assessment/cases/{case}/identities` | read |
| GET | `/assessment/cases/{case}/events` | read |
| GET | `/assessment/cases/{case}/events/{id}` | read |
| GET | `/assessment/cases/{case}/event-values` | read |
| GET | `/assessment/cases/{case}/files` | read |
| GET | `/assessment/cases/{case}/settings` | read |
| GET | `/assessment/cases/{case}/admins` | read |
| POST | `/assessment/cases/{case}/analyze` | write |
| PUT | `/assessment/cases/{case}/findings/{id}/review` | write |
| PUT | `/assessment/cases/{case}/accounts` | write |
| PUT | `/assessment/cases/{case}/admins` | write |
| POST | `/assessment/cases/{case}/allowlist` | write |
| DELETE | `/assessment/cases/{case}/allowlist/{id}` | write |
| POST | `/assessment/cases/{case}/upload` | write |
| POST | `/assessment/cases/{case}/uploads` | write |
| POST | `/assessment/cases/{case}/uploads/ack` | write |
| POST | `/assessment/cases/{case}/uploads/complete` | write |
| POST | `/assessment/cases/{case}/uploads/abort` | write |
| GET | `/assessment/cases/{case}/analyze/status` | read |
| GET | `/assessment/cases/{case}/uploads/parts` | write |
| GET | `/assessment/cases/{case}/export/{name}` | export |
| GET | `/assessment/upload-config` | read |

`/assessment` is threat investigation. The `GET`s read the `awsca_*` tables; everything that changes something goes to the assessment service at `NHI_ASSESSMENT_SERVICE_URL`. Lists take `limit` and `offset`. The events take `actor`, `ip`, `key`, `source`, `region`, `type`, `error`, `account`, `event_name` and `session`, each also as `not_…`, and `range`, `from`, `to`, `errors=1`, `writes=1`, `file`, `finding`, `q` and `sort`. `event-values?field=…` counts what one of them holds within the other filters; `field=hour` and `field=day` are for the timeline.

`/behaviour` answers for each identity what is normal and what is not: `seen` (how many actions, resources, networks and countries it is known for), `fresh` (by kind of anomaly in the last 30 days that nobody called expected: `count` and up to three `names`), `week` (the last 7 days: `peak`, `calls`, `failed`) and `by_hour`.

`/anomalies/identities` groups what is unusual by identity, the most urgent first. `/monitor` answers how the NHI monitor is doing: per connection when it last looked, sign-ins and changes per day, and which signals it knows. `/alerts` holds the alerts of the monitor and those of this service in one list; `mode=trial` shows what a signal on trial would have reported.

A connection with `read_elsewhere` belongs to your discovery service. It cannot be read, paused, changed or removed here (409 `READ_ELSEWHERE`).

## Incidents

Read from the tables of your threat detection, see [DATA.md](DATA.md#threat-detection-itdr).

| | Path | Needs |
|---|---|---|
| GET | `/incidents` | read |
| GET | `/incidents/{id}` | read |
| POST | `/incidents/actions` | write |
| POST | `/incidents/{id}/steps/{step}` | write; `not_required` needs an administrator |
| POST | `/incidents/{id}/guide/{step}` | write |
| GET | `/incidents/accounts` | read |
| GET | `/incidents/critical` | read |
| GET | `/incidents/rules` | read |
| GET | `/incidents/rules/{id}` | read |
| POST | `/incidents/rules/actions` | write |

`/incidents/{id}` carries the whole page: `alerts`, `actions` (mitigations), `accounts`, `hops`, `events`, `related`, `story` (the attacks that were seen, in order) and `next` (what usually follows, see [ATTACKS.md](ATTACKS.md)). An incident can be resolved only when every mitigation is `EXECUTED` or somebody said that it was done by hand or is not required.

It also carries `due_at` (by when an answer is due, where the threat detection says so) and `guide` (the ticked steps of the guided investigation: `confirm`, `timeline`, `source`, `changes`, `contain`, `passwords`, `findings`).

`/incidents/actions` takes `ids` and an `action`: `assign`, `note`, `resolve`, `false_positive` (needs a `note` with the reason) and `reopen` (only for a false positive). `/steps/{step}` takes `done`, `not_required` and `note`; `/guide/{step}` takes `done`.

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
| POST | `/fixes/preview` | read |

A plan has `way`: `guided` is a list of steps for a person, `one_click` is carried out by the service. `POST /fixes/preview` takes `{finding_ids, choices?}` and answers for each finding with `state`: `ready` (with what changes, what stops working, how it is undone, the risk and how many approvals), `planned`, `off`, `by_hand` or `closed`, and `why`. `POST /plans` with `{finding_ids, way: "one_click", submit: true}` makes the fix.

Actions of a plan: `submit`, `approve`, `reject`, `step`, `applied`, `cancel`, `assign`, `comment`, and for one-click fixes `run` (again after it failed), `undo` and `by_hand`. `run` in the answer says how far it is: `queued`, `running`, `done` or `failed`.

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
| GET | `/connections/names` | read |
| GET | `/connections/{id}/fixes` | read |
| PUT | `/connections/{id}/fixes` | integrations |
| POST | `/connections/{id}/fixes/check` | integrations |
| POST | `/connections/{id}/sync` | operate |

`/connections/{id}/fixes` is the access for one-click fixes: `PUT` takes `ref` (where the secret is, never the secret), `enabled`, `allowed_actions` and `required_approvals`. `/fixes/check` tries it without changing anything.

The last column is the right from `internal/authz`; who has it is in [SECURITY.md](SECURITY.md#roles). Approving a fix is an action of `POST /plans/{id}/actions`, which checks each action by itself.

## Compared with the discovery API spec

The twelve endpoints of the spec are here with their paths, parameters, fields and error codes. New are the pages it did not cover: posture, findings, fixes, alerts, behaviour, investigations, leaked secrets, graph, changes, reports, connections and users. Differences are listed at the end of [SCHEMA.md](SCHEMA.md#things-that-did-not-agree-with-each-other).

## Large workspaces

Every list is cut into pages by the database. `page_size` is at most 100, and nobody can page deeper than 10,000 rows: `pagination.more` is `true` when there are more, and the filters are the way to them. Counts stop at 10,000 for the same reason. Numbers over a longer time, such as those of `/activity/summary`, come from daily sums, so they cost the same whatever the number of events.

`backend/internal/api/scale_test.go` (`TestManyRows`) fills a workspace and fails when a page gets slow.
