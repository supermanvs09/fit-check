# The attack story

An incident shows the attacks that were seen, in the order they happened, and below them what may come next. This says where each part comes from.

| Part | From |
|---|---|
| Which attacks, when, by whom, from where, against what | your alerts (`itdr_test_alerts`) |
| Name, what it is, what it gives, what stops it, where it shows | our catalogue, `internal/catalog/attacks.go` |
| Whether a hold is done, to do or not planned | your mitigations of this incident |
| What may come next | our catalogue |

**What may come next was not seen and is not a forecast.** It says what usually follows after these attacks in published cases, and it has no probability on purpose: nothing we have could prove one. The page always says "not seen here".

## How an alert becomes a step

1. The platform and the ATT&CK number of the alert (`mitre_id`) find the attack, first the exact number, then its family.
2. Neighbouring alerts of the same attack become one step.
3. An alert that is not in the catalogue is a step under its own name, without explanations.

`internal/catalog/attacks_test.go` keeps the catalogue whole.

## How far it came

| | | Example |
|---|---|---|
| 1 | Got in | password spray, stolen session, leaked key |
| 2 | Got further | Kerberoasting, a role in another account |
| 3 | Administrator | Global administrator, cluster-admin |
| 4 | Full control | DCSync, Golden Ticket, a second identity provider |
| 5 | Damage | data copied, encrypted or deleted |

## What the order is based on

| Platform | Cases and guidance |
|---|---|
| Active Directory | [Microsoft: critical threats to AD DS](https://www.microsoft.com/en-us/windows-server/blog/2025/12/09/microsofts-guidance-to-help-mitigate-critical-threats-to-active-directory-domain-services-in-2025), [Defender for Identity alerts](https://learn.microsoft.com/en-us/defender-for-identity/alerts-mdi-classic) |
| Entra ID | [Storm-0501](https://www.microsoft.com/en-us/security/blog/2025/08/27/storm-0501s-evolving-techniques-lead-to-cloud-based-ransomware/), Midnight Blizzard as told by [Wiz](https://www.wiz.io/blog/midnight-blizzard-microsoft-breach-analysis-and-best-practices) and [SpecterOps](https://specterops.io/blog/2024/02/02/microsoft-breach-what-happened-what-should-azure-admins-do/) |
| Okta, PingOne | [Cross-tenant impersonation](https://sec.okta.com/articles/2023/08/cross-tenant-impersonation-prevention-and-detection) |
| AWS | [Datadog](https://securitylabs.datadoghq.com/articles/tales-from-the-cloud-trenches-the-attacker-doth-persist-too-much/), [Unit 42](https://unit42.paloaltonetworks.com/large-scale-cloud-extortion-operation/), [Halcyon](https://www.halcyon.ai/blog/abusing-aws-native-services-ransomware-encrypting-s3-buckets-with-sse-c) |
| GitHub | [Cloud Security Alliance](https://labs.cloudsecurityalliance.org/research/csa-research-note-oidc-trust-chain-abuse-cloud-takeover-2026/) |
| Kubernetes | [Microsoft: threat landscape](https://microsoft.com/en-us/security/blog/2025/04/23/understanding-the-threat-landscape-for-kubernetes-and-containerized-assets), [threat matrix](https://microsoft.com/en-us/security/blog/2022/12/07/mitigate-threats-with-the-new-threat-matrix-for-kubernetes) |
| All | [MITRE ATT&CK](https://attack.mitre.org/techniques/enterprise/), [Attack Flow](https://center-for-threat-informed-defense.github.io/attack-flow/overview/) |

## To add or change one

Add it to the list in `internal/catalog/attacks.go`: a key, its platform, its number of ATT&CK, one plain sentence each for what it is and what it gives, what stops it, and the keys of what it opens. Nothing in there says how an attack is carried out, and it should stay that way.
