# Collectors: how platforms are read

| Read by this service | Read by a collector outside of it |
|---|---|
| Kubernetes, Kong, Jenkins, Vault, PostgreSQL, RabbitMQ | AWS, Entra ID, Okta, PingOne, GitHub, Kafka |

For the first group, connect the platform in the dashboard and it is read on schedule. For the second, the dashboard makes the connection and queues the reads; your scanner has to carry them out. Until it does, such a connection says "First read to come".

## The easiest way

Write the scanner in Go inside this module, next to `internal/connectors`. Fill an `ingest.Batch` and call:

```go
run, err := ingest.Start(ctx, db, tenant, connectionID, "aws-collector", time.Now())
res, err := ingest.Apply(ctx, db, ingest.Run{ID: run, Tenant: tenant, Connection: connectionID, Platform: "aws", At: time.Now(), Complete: true}, batch)
err = ingest.Finish(ctx, db, tenant, run, "complete", res, ingest.Problem{}, time.Now())
```

`ingest` makes stable ids, writes new and changed objects, records what changed field by field, marks what is gone, and works out who is an administrator. The posture engine then runs by itself.

## In another language, straight into the tables

1. **Take a read** from the queue. `SKIP LOCKED` lets several collectors share it.

   ```sql
   UPDATE sync_run SET status = 'running', started_at = now(), locked_until = now() + interval '30 minutes'
   WHERE id = (SELECT r.id FROM sync_run r JOIN platform_connection c ON c.id = r.connection_id
               WHERE r.status = 'queued' AND c.platform = 'aws' AND c.deleted_at IS NULL
               ORDER BY r.started_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED)
   RETURNING id, connection_id;
   ```

   A read whose `locked_until` has passed is marked as failed, and the next one starts over.
2. **Sign in** with what `platform_connection.credential_ref` names. It is a reference, never the secret: `vault:kv/nhi/aws`, `aws-sm:…`, `azure-kv:…`, `gcp-sm:…`, `env:…` or `file:…`.
3. **Write the objects**, each with `last_sync_run_id` of this read. Ids must be the same on every read.
4. **Mark what is gone**: after a complete read, set `deleted_at` on live rows of the connection that this read did not see. Never after a partial one.
5. **Finish**: `status` is `complete`, `partial` or `failed`, with `finished_at`, the counts, and `error_detail = {"message": "…"}`. The engine only uses connections whose last complete read is known, and a partial read removes nothing and fixes nothing.

## What a platform calls its objects

The values for `principal_type`, `credential_type`, `role_type`, `binding_type` and `scope_type` are those of table 1.2 in your document. `internal/catalog/platforms.go` lists all of them, with the subject type each becomes.

## Details in `raw_payload`

Checks read these keys. A key that is missing means "not known": the check is left out and costs no points.

| On | Key | Meaning |
|---|---|---|
| any principal | `email`, `namespace` | shown on its page; used in the steps of a fix |
| any person | `mfa` | true when a second step is set up. Without it nothing is said about sign-in |
| `aws_iam_role` | `trusted_services` | list of services its trust policy names, such as `lambda.amazonaws.com`. It decides whether somebody with `iam:PassRole` can use the role |
| `k8s_service_account`, `k8s_workload` | `automount_token` | its token is mounted by default |
| `aws_ec2_instance` | `imds_v2_required`, `instance_id` | the metadata service asks for a session token |
| `entra_app_registration` | `sign_in_audience` | who may sign in to it |
| `kong_service` | `auth_plugins` | list of authentication plugins on it or its routes |
| Kong, Vault, network-bound identities | `network_limited` | works only from named networks |
| credential | `person` | the person it was made for |
| credential | `password_hash` | method of the hash, such as `md5` or `scram-sha-256` |
| credential | `policies` | Vault token: names of its policies |
| credential | `auto_renew` | certificate renews by itself |

`binding.trust_condition` may hold `account` (the outside account), `external_id` (true when one is asked for) and `conditions` (true when the trust has further conditions).

**Never write a secret value** into any column. `fingerprint` is the SHA-256 of the value, only to match it with leaks.

## Activity and leaked secrets

- Calls from CloudTrail, Entra sign-in logs and the like go into `activity_event`, one row per call. Behaviour, unused rights and the activity page are made from it.
- Findings of a code scanner (Gitleaks, TruffleHog …) go into `secret_finding`, with `redacted` instead of the value, and each scanned repository into `code_repository`.

## A platform that is not in the list

1. Add it to `internal/catalog/platforms.go`: name, scope, object types and which of them are identities.
2. Add its checks to `internal/catalog/rules.go`. Most are shared; only name the words and commands of the platform.
3. Add its logo to `frontend/src/components/brand-marks.ts`.
4. Write a reader in `internal/connectors`, or a collector as above.

No table changes. GitLab, Azure DevOps and Google Cloud would be added this way.
