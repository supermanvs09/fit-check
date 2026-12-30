package demo

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/store"
)

//go:embed cases.sql
var caseTables string

// CaseTables makes the empty tables of the assessment service in a schema. In
// a real database that service makes them.
func CaseTables(ctx context.Context, db *store.DB, s store.Schema) error {
	_, err := db.Pool.Exec(ctx, strings.ReplaceAll(caseTables, "{{schema}}", s.String()))
	return err
}

const day = 24 * time.Hour

func stamp(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05Z") }

func jsonOf(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}

// who is an identity in the logs and what it does on an ordinary day.
type who struct {
	actor, kind, nature, uiType string
	origin                      string // who handed it its credentials
	ip, agent, key, session     string
	perDay, from, to            int      // calls a day, between these hours
	calls                       []string // service:Name, with ! in front if it writes, or ? if it is sometimes refused
	account, region             string
}

// logged is a call as it is stored.
type logged struct {
	id, at, source, name, region, ip, agent, code, message, account, uiType, key, session, actor, category string
	write                                                                                                  bool
	file                                                                                                   int64
	details                                                                                                at
}

// seen is something the analysis found. The events behind it are the calls of
// actor with one of these names, from ip if there is one.
type seen struct {
	rule, title, severity, tactic, technique, actor, target, confidence string
	refused                                                             bool
	summary, about, fix                                                 string
	calls                                                               string
	ip                                                                  string
	story                                                               int64
	expected                                                            string // set aside by the list of what is expected, with this note
	facts                                                               at
	id                                                                  int64
	events                                                              []*logged
}

var caseGuide = map[string]int64{"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}

const (
	intruder = "185.220.101.34"
	second   = "45.83.64.19"
	officeIP = "198.51.100.24"
	vpnIP    = "198.51.100.61"
	buildIP  = "203.0.113.40"
	appIP    = "10.20.4.12"
)

// caseFile puts together one case.
type caseFile struct {
	id, name string
	made     time.Time
	rng      *rand.Rand
	events   []*logged
	people   []who
}

func (f *caseFile) call(w who, t time.Time, what string, set func(*logged)) *logged {
	write, maybe := strings.HasPrefix(what, "!"), strings.HasPrefix(what, "?")
	what = strings.TrimLeft(what, "!?")
	svc, name, _ := strings.Cut(what, ":")
	e := &logged{at: stamp(t), source: svc + ".amazonaws.com", name: name, region: w.region, ip: w.ip, agent: w.agent, account: w.account, uiType: w.uiType, key: w.key, session: w.session, actor: w.actor, write: write, category: "Management"}
	if e.region == "" {
		e.region = "eu-west-1"
	}
	if svc == "iam" || svc == "sts" && w.region == "" {
		e.region = "us-east-1"
	}
	if name == "GetObject" || name == "PutObject" || name == "Invoke" {
		e.category = "Data"
	}
	if maybe && f.rng.IntN(5) == 0 {
		e.code, e.message = "AccessDenied", "User is not authorized to perform: "+svc+":"+name
	} else if f.rng.IntN(90) == 0 {
		e.code, e.message = "ThrottlingException", "Rate exceeded"
	}
	if set != nil {
		set(e)
	}
	h := ids.Hash(f.id, e.actor, e.name, e.at, fmt.Sprint(len(f.events)))
	e.id = h[:8] + "-" + h[8:12] + "-4" + h[13:16] + "-a" + h[17:20] + "-" + h[20:32]
	f.events = append(f.events, e)
	return e
}

// ordinary fills the days from..to with what these identities always do.
func (f *caseFile) ordinary(from, to time.Time) {
	for d := from.Truncate(day); d.Before(to); d = d.Add(day) {
		weekend := d.Weekday() == time.Saturday || d.Weekday() == time.Sunday
		for _, w := range f.people {
			n := w.perDay
			if n > 0 {
				n += f.rng.IntN(max(1, w.perDay/3))
			}
			if weekend && w.nature == "human" {
				n = 0
			} else if weekend {
				n = n * 2 / 3
			}
			for range n {
				t := d.Add(time.Duration(w.from*3600+f.rng.IntN(max(1, (w.to-w.from)*3600))) * time.Second)
				if t.After(from) && t.Before(to) {
					f.call(w, t, w.calls[f.rng.IntN(len(w.calls))], nil)
				}
			}
		}
	}
}

func (e *logged) record() []byte {
	user := at{"type": e.uiType, "arn": "arn:aws:iam::" + strings.Replace(e.actor, ":", ":", 1), "accountId": e.account, "accessKeyId": e.key}
	if e.session != "" {
		user["sessionContext"] = at{"sessionIssuer": at{"type": "Role", "userName": e.actor[strings.LastIndex(e.actor, "/")+1:]}, "attributes": at{"mfaAuthenticated": "false"}}
		user["principalId"] = "AROAEXAMPLE:" + e.session
	}
	rec := at{"eventVersion": "1.11", "eventID": e.id, "eventTime": e.at, "eventSource": e.source, "eventName": e.name, "awsRegion": e.region, "sourceIPAddress": e.ip, "userAgent": e.agent, "userIdentity": user, "readOnly": !e.write,
		"recipientAccountId": e.account, "eventCategory": e.category, "managementEvent": e.category == "Management", "eventType": "AwsApiCall", "tlsDetails": at{"tlsVersion": "TLSv1.3"}}
	if e.code != "" {
		rec["errorCode"], rec["errorMessage"] = e.code, e.message
	}
	for k, v := range e.details {
		rec[k] = v
	}
	var b bytes.Buffer
	z := zlib.NewWriter(&b)
	_ = json.NewEncoder(z).Encode(rec)
	_ = z.Close()
	return b.Bytes()
}

// investigations stores three cases: an account that was broken into, one
// where a few things need an answer, and one whose logs are not read yet.
func (w *world) investigations(ctx context.Context, db *store.DB, t *store.Tenant) error {
	if err := CaseTables(ctx, db, t.Schema); err != nil {
		return err
	}
	for _, build := range []func(context.Context, *store.DB, *store.Tenant) error{w.brokenInto, w.partnerAccount, w.notReadYet} {
		if err := build(ctx, db, t); err != nil {
			return err
		}
	}
	return nil
}

func words(s string) []string { return strings.Fields(s) }

func (w *world) brokenInto(ctx context.Context, db *store.DB, t *store.Tenant) error {
	f := &caseFile{id: "c" + ids.Hash(t.ID, "case-1")[:10], name: "Production account, leaked build key", rng: rand.New(rand.NewPCG(41, 7)), made: w.today.Add(-26 * time.Hour)}
	acct := func(s string) string { return prod + ":" + s }
	browser, cli, sdk, tf := "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/142.0", "aws-cli/2.31.8 md/awscrt#0.27.6", "aws-sdk-go-v2/1.39.2", "Terraform/1.13.3 aws-sdk-go-v2/1.39.2"
	f.people = []who{
		{actor: acct("user/priya.nair"), kind: "IAM user", nature: "human", uiType: "IAMUser", ip: officeIP, agent: browser, key: "", perDay: 9, from: 8, to: 17, account: prod, calls: words("signin:ConsoleLogin ec2:DescribeInstances cloudwatch:GetMetricData logs:FilterLogEvents rds:DescribeDBInstances !ec2:CreateTags ?iam:ListUsers")},
		{actor: acct("user/tomas.reyes"), kind: "IAM user", nature: "human", uiType: "IAMUser", ip: vpnIP, agent: cli, key: "AKIAEXAMPLEREYES0001", perDay: 7, from: 9, to: 18, account: prod, calls: words("sts:GetCallerIdentity s3:ListBuckets ecs:DescribeServices !ecs:UpdateService ?kms:Decrypt logs:FilterLogEvents")},
		{actor: acct("role/aws-reserved/sso.amazonaws.com/eu-west-1/AWSReservedSSO_PlatformAdmin_4c1e"), kind: "SSO role", nature: "human", uiType: "AssumedRole", ip: officeIP, agent: browser, key: "ASIAEXAMPLESSO000001", session: "daniel.osei@aster.example", perDay: 6, from: 8, to: 17, account: prod, calls: words("iam:ListRoles iam:GetRole cloudtrail:DescribeTrails !iam:UpdateAssumeRolePolicy ec2:DescribeSecurityGroups organizations:ListAccounts")},
		{actor: acct("user/ci-deploy"), kind: "IAM user", nature: "non-human", uiType: "IAMUser", ip: buildIP, agent: tf, key: "AKIAEXAMPLECIDEPLOY1", perDay: 16, from: 6, to: 20, account: prod, calls: words("sts:GetCallerIdentity ecr:DescribeRepositories !ecr:PutImage !ecs:RegisterTaskDefinition !ecs:UpdateService !lambda:UpdateFunctionCode s3:GetObject")},
		{actor: acct("role/payments-api"), kind: "role session", nature: "non-human", uiType: "AssumedRole", ip: appIP, agent: sdk, key: "ASIAEXAMPLEPAYMENTS1", session: "i-0a41c9e2b7d35f810", perDay: 24, from: 0, to: 24, account: prod, calls: words("secretsmanager:GetSecretValue kms:Decrypt !sqs:SendMessage dynamodb:DescribeTable sts:GetCallerIdentity")},
		{actor: acct("role/order-worker"), kind: "role session", nature: "non-human", uiType: "AssumedRole", ip: "10.20.4.31", agent: sdk, key: "ASIAEXAMPLEORDERS001", session: "order-worker-7d9f", perDay: 14, from: 0, to: 24, account: prod, calls: words("sqs:GetQueueAttributes kms:Decrypt !s3:PutObject s3:GetObject")},
		{actor: acct("role/datadog-integration"), kind: "role session", nature: "non-human", uiType: "AssumedRole", origin: "555010000001:role/collector", ip: "192.0.2.77", agent: "Datadog/agent-less", key: "ASIAEXAMPLEDATADOG01", session: "datadog", perDay: 18, from: 0, to: 24, account: prod, calls: words("cloudwatch:ListMetrics cloudwatch:GetMetricData ec2:DescribeInstances rds:DescribeDBInstances tagging:GetResources")},
		{actor: acct("service/autoscaling.amazonaws.com"), kind: "AWS service", nature: "non-human", uiType: "AWSService", ip: "autoscaling.amazonaws.com", agent: "autoscaling.amazonaws.com", perDay: 7, from: 0, to: 24, account: prod, calls: words("!ec2:RunInstances !ec2:TerminateInstances ec2:DescribeInstances")},
		{actor: data + ":role/warehouse-loader", kind: "role session", nature: "non-human", uiType: "AssumedRole", origin: acct("role/data-export"), ip: "10.44.2.9", agent: sdk, key: "ASIAEXAMPLEWAREHOUS1", session: "nightly-load", perDay: 9, from: 1, to: 4, account: data, region: "eu-central-1", calls: words("s3:GetObject !s3:PutObject glue:GetTable !glue:StartJobRun")},
		{actor: acct("role/data-export"), kind: "role session", nature: "non-human", uiType: "AssumedRole", ip: "10.20.6.5", agent: sdk, key: "ASIAEXAMPLEEXPORT001", session: "export-task", perDay: 5, from: 1, to: 3, account: prod, calls: words("s3:ListObjectsV2 s3:GetObject sts:GetCallerIdentity")},
		{actor: acct("user/marcus.bell"), kind: "IAM user", nature: "human", uiType: "IAMUser", ip: officeIP, agent: browser, perDay: 4, from: 9, to: 16, account: prod, calls: words("signin:ConsoleLogin billing:GetCostAndUsage ce:GetCostForecast ?s3:GetBucketPolicy")},
	}
	end := w.today.Truncate(day).Add(-30 * time.Hour) // the logs were taken out before the case was opened
	start := end.Add(-13 * day)
	f.ordinary(start, end)

	// the break-in: two days before the logs end, at night
	night := end.Truncate(day).Add(-2*day + 2*time.Hour + 14*time.Minute)
	by := func(actor, kind string) who {
		for _, p := range f.people {
			if p.actor == actor {
				p.ip, p.agent, p.region = intruder, "aws-cli/2.15.0 Python/3.11 Linux/6.1", ""
				return p
			}
		}
		return who{actor: actor, uiType: kind, ip: intruder, agent: "aws-cli/2.15.0 Python/3.11 Linux/6.1", account: prod}
	}
	do := func(p who, after int, call string, set func(*logged)) {
		f.call(p, night.Add(time.Duration(after)*time.Second), call, set)
	}
	ok := func(d at) func(*logged) { return func(e *logged) { e.code, e.message, e.details = "", "", d } }
	no := func(e *logged) {
		e.code, e.message = "AccessDenied", "User is not authorized to perform: "+strings.TrimSuffix(e.source, ".amazonaws.com")+":"+e.name
	}
	ci := by(acct("user/ci-deploy"), "IAMUser")
	do(ci, 0, "sts:GetCallerIdentity", ok(nil))
	for i, c := range words("iam:ListUsers iam:ListRoles iam:ListAttachedUserPolicies s3:ListBuckets secretsmanager:ListSecrets ec2:DescribeInstances rds:DescribeDBInstances lambda:ListFunctions organizations:DescribeOrganization cloudtrail:DescribeTrails guardduty:ListDetectors kms:ListKeys") {
		set := ok(nil)
		if i%3 == 1 {
			set = no
		}
		do(ci, 95+i*21, c, set)
	}
	for i := range 14 {
		do(ci, 420+i*9, "iam:"+[]string{"GetPolicyVersion", "SimulatePrincipalPolicy", "GetAccountAuthorizationDetails"}[i%3], no)
	}
	do(ci, 760, "!iam:CreateUser", ok(at{"requestParameters": at{"userName": "backup-sync"}}))
	do(ci, 771, "!iam:AttachUserPolicy", ok(at{"requestParameters": at{"userName": "backup-sync", "policyArn": "arn:aws:iam::aws:policy/AdministratorAccess"}}))
	do(ci, 790, "!iam:CreateAccessKey", ok(at{"requestParameters": at{"userName": "backup-sync"}}))
	bs := who{actor: acct("user/backup-sync"), kind: "IAM user", nature: "non-human", uiType: "IAMUser", origin: acct("user/ci-deploy"), ip: second, agent: "Boto3/1.34 Python/3.11", key: "AKIAEXAMPLEBACKUPSY1", account: prod}
	do(bs, 1330, "sts:GetCallerIdentity", ok(nil))
	do(bs, 1351, "!iam:UpdateAssumeRolePolicy", ok(at{"requestParameters": at{"roleName": "data-export"}}))
	do(bs, 1410, "!sts:AssumeRole", ok(at{"requestParameters": at{"roleArn": "arn:aws:iam::" + prod + ":role/data-export", "roleSessionName": "sync"}}))
	for i, s := range words("payments/stripe-key payments/db-main loyalty/api-token") {
		do(bs, 1490+i*8, "secretsmanager:GetSecretValue", ok(at{"requestParameters": at{"secretId": s}}))
	}
	do(bs, 1600, "!cloudtrail:StopLogging", ok(at{"requestParameters": at{"name": "aster-org-trail"}}))
	do(bs, 1622, "!guardduty:DeleteDetector", no)
	de := by(acct("role/data-export"), "AssumedRole")
	de.ip, de.session, de.key, de.agent = second, "sync", "ASIAEXAMPLESTOLEN001", bs.agent
	do(de, 1700, "s3:ListObjectsV2", ok(at{"requestParameters": at{"bucketName": "aster-customer-exports"}}))
	for i := range 86 {
		do(de, 1720+i*17, "s3:GetObject", ok(at{"requestParameters": at{"bucketName": "aster-customer-exports", "key": fmt.Sprintf("customers/2026/part-%04d.parquet", i)}, "additionalEventData": at{"bytesTransferredOut": 48_000_000 + f.rng.IntN(9_000_000)}}))
	}
	do(bs, 3300, "!s3:PutBucketPolicy", ok(at{"requestParameters": at{"bucketName": "aster-customer-exports"}}))
	do(bs, 3420, "!ec2:RunInstances", ok(at{"requestParameters": at{"instanceType": "p4d.24xlarge", "minCount": 4}}))
	do(bs, 3460, "!ec2:RunInstances", func(e *logged) {
		e.code, e.message, e.region = "InstanceLimitExceeded", "You have requested more instances than your current limit", "us-west-2"
	})

	// somebody opens a door by mistake, and an admin works at night
	pn := by(acct("user/priya.nair"), "IAMUser")
	pn.ip, pn.agent = "203.0.113.118", browser
	door := night.Add(-3*day + 13*time.Hour)
	for i := range 6 {
		f.call(pn, door.Add(time.Duration(i*13)*time.Second), "signin:ConsoleLogin", func(e *logged) { e.code, e.message = "Failed authentication", "" })
	}
	f.call(pn, door.Add(100*time.Second), "signin:ConsoleLogin", ok(at{"additionalEventData": at{"MFAUsed": "No"}}))
	f.call(pn, door.Add(11*time.Minute), "!ec2:AuthorizeSecurityGroupIngress", ok(at{"requestParameters": at{"groupId": "sg-0b7e21c4", "cidrIp": "0.0.0.0/0", "fromPort": 5432, "toPort": 5432}}))
	f.call(pn, door.Add(14*time.Minute), "!rds:ModifyDBInstance", ok(at{"requestParameters": at{"dBInstanceIdentifier": "orders-replica", "publiclyAccessible": true}}))
	so := by(f.people[2].actor, "AssumedRole")
	so.ip, so.agent = vpnIP, browser
	late := night.Add(-6*day + 20*time.Hour)
	f.call(so, late, "!iam:CreatePolicyVersion", ok(nil))
	f.call(so, late.Add(3*time.Minute), "!iam:AttachRolePolicy", ok(at{"requestParameters": at{"roleName": "order-worker"}}))
	f.call(so, late.Add(9*time.Minute), "!kms:PutKeyPolicy", ok(nil))
	root := who{actor: acct("root"), kind: "Root user", nature: "human", uiType: "Root", ip: officeIP, agent: browser, account: prod}
	f.call(root, start.Add(33*time.Hour), "signin:ConsoleLogin", ok(at{"additionalEventData": at{"MFAUsed": "Yes"}}))
	f.call(root, start.Add(33*time.Hour+4*time.Minute), "account:GetContactInformation", ok(nil))
	f.people = append(f.people, bs, root)

	found := []*seen{
		{rule: "S3-EXFIL-01", title: "Many objects read from one bucket in minutes", severity: "critical", tactic: "Exfiltration", technique: "T1530", actor: acct("role/data-export"), target: "aster-customer-exports", confidence: "Confirmed", story: 1, calls: "ListObjectsV2 GetObject", ip: second,
			summary: "86 objects, about 4.5 GB, were read from aster-customer-exports in 24 minutes by a session named sync.", about: "An identity that normally reads a few objects a night read a whole bucket, from an address it has never used.", fix: "End every session of the role data-export, remove the changed trust policy and find out which customers the exported files are about.", facts: at{"objects": 86, "usual_per_day": 4, "bucket": "aster-customer-exports"}},
		{rule: "IAM-ADMIN-02", title: "New user given administrator rights", severity: "critical", tactic: "Persistence", technique: "T1136.003", actor: acct("user/ci-deploy"), target: "backup-sync", confidence: "Confirmed", story: 1, calls: "CreateUser AttachUserPolicy", ip: intruder,
			summary: "ci-deploy created the user backup-sync and attached AdministratorAccess to it eleven seconds later.", about: "A build identity has no reason to create users. A new user with administrator rights is a way back in after the first key is taken away.", fix: "Delete the user backup-sync with its access key and look for other identities it created.", facts: at{"policy": "AdministratorAccess"}},
		{rule: "KEY-LEAK-01", title: "Access key used from an unknown network", severity: "critical", tactic: "Initial Access", technique: "T1078.004", actor: acct("user/ci-deploy"), target: "AKIAEXAMPLECIDEPLOY1", confidence: "Confirmed", story: 1, calls: "GetCallerIdentity", ip: intruder,
			summary: "The key of ci-deploy is only used from your build network. At night it was used from an anonymising network.", about: "Long-lived keys work from anywhere. The first call asked who the key belongs to, which people do with a key they have found.", fix: "Deactivate the access key of ci-deploy now and give the build a role instead of a key.", facts: at{"usual_address": buildIP}},
		{rule: "LOG-OFF-01", title: "CloudTrail logging switched off", severity: "critical", tactic: "Defense Evasion", technique: "T1562.008", actor: acct("user/backup-sync"), target: "aster-org-trail", confidence: "Confirmed", story: 1, calls: "StopLogging", ip: second,
			summary: "backup-sync stopped the trail aster-org-trail. What happened later is only known from Event history.", about: "Without the trail nobody can see which objects are read.", fix: "Start logging on aster-org-trail again and forbid StopLogging with an organisation policy.", facts: at{"trail": "aster-org-trail"}},
		{rule: "SEC-READ-01", title: "Secrets read that this user never read before", severity: "high", tactic: "Credential Access", technique: "T1555.006", actor: acct("user/backup-sync"), target: "payments/stripe-key", confidence: "Confirmed", story: 1, calls: "GetSecretValue", ip: second,
			summary: "Three secrets were read within 16 seconds: payments/stripe-key, payments/db-main and loyalty/api-token.", about: "Whoever read them can use them outside of AWS as well.", fix: "Replace the three secrets and look for their use since that night.", facts: at{"secrets": []string{"payments/stripe-key", "payments/db-main", "loyalty/api-token"}}},
		{rule: "IAM-KEY-01", title: "Access key created for another user", severity: "high", tactic: "Persistence", technique: "T1098.001", actor: acct("user/ci-deploy"), target: "backup-sync", confidence: "Confirmed", story: 1, calls: "CreateAccessKey", ip: intruder,
			summary: "ci-deploy made an access key for backup-sync.", about: "The key goes on working when the one of ci-deploy is deactivated.", fix: "Delete the user backup-sync with its access key and look for other identities it created."},
		{rule: "IAM-TRUST-01", title: "Role can be assumed by a new identity", severity: "high", tactic: "Privilege Escalation", technique: "T1098.003", actor: acct("user/backup-sync"), target: "data-export", confidence: "Confirmed", story: 1, calls: "UpdateAssumeRolePolicy AssumeRole", ip: second,
			summary: "The trust policy of data-export was changed so that backup-sync can assume it, and it did a minute later.", about: "The role can read every customer export.", fix: "End every session of the role data-export, remove the changed trust policy and find out which customers the exported files are about."},
		{rule: "S3-POLICY-01", title: "Bucket opened to another account", severity: "high", tactic: "Exfiltration", technique: "T1537", actor: acct("user/backup-sync"), target: "aster-customer-exports", confidence: "Probable", story: 1, calls: "PutBucketPolicy", ip: second,
			summary: "The bucket policy now lets an account outside of your organisation list and read the bucket.", about: "The data can be copied later without any key of yours.", fix: "Put back the bucket policy of aster-customer-exports and block access from outside the organisation."},
		{rule: "ENUM-DENY-01", title: "Many refused calls in a row", severity: "high", tactic: "Discovery", technique: "T1087.004", actor: acct("user/ci-deploy"), target: "iam.amazonaws.com", confidence: "Confirmed", refused: true, story: 1, calls: "GetPolicyVersion SimulatePrincipalPolicy GetAccountAuthorizationDetails", ip: intruder,
			summary: "14 calls to IAM were refused within two minutes.", about: "Trying out what a key may do is what comes after finding one.", fix: "Deactivate the access key of ci-deploy now and give the build a role instead of a key."},
		{rule: "EC2-GPU-01", title: "Large machines started in a region you do not use", severity: "high", tactic: "Impact", technique: "T1496", actor: acct("user/backup-sync"), target: "p4d.24xlarge", confidence: "Probable", story: 1, calls: "RunInstances", ip: second,
			summary: "Four p4d.24xlarge were started in eu-west-1; a second attempt in us-west-2 failed because of the limit.", about: "Such machines are mostly started to mine coins at your cost.", fix: "Stop the four instances and look at the bill of the last days."},
		{rule: "GD-OFF-01", title: "Attempt to switch off GuardDuty", severity: "medium", tactic: "Defense Evasion", technique: "T1562.001", actor: acct("user/backup-sync"), target: "guardduty.amazonaws.com", confidence: "Confirmed", refused: true, story: 1, calls: "DeleteDetector", ip: second,
			summary: "The call was refused, so GuardDuty is still on.", about: "It is managed from another account, which protected it here.", fix: "Nothing to undo. Keep GuardDuty managed from the security account."},
		{rule: "ENUM-01", title: "Users, roles, buckets and keys listed at once", severity: "medium", tactic: "Discovery", technique: "T1580", actor: acct("user/ci-deploy"), target: "12 services", confidence: "Probable", story: 1, calls: "ListUsers ListRoles ListAttachedUserPolicies ListBuckets ListSecrets DescribeTrails ListDetectors ListKeys ListFunctions DescribeOrganization", ip: intruder,
			summary: "Twelve kinds of resources were listed within five minutes.", about: "The build has never listed any of them.", fix: "Deactivate the access key of ci-deploy now and give the build a role instead of a key."},
		{rule: "CON-FAIL-01", title: "Sign-in after repeated failures, without MFA", severity: "medium", tactic: "Initial Access", technique: "T1110", actor: acct("user/priya.nair"), target: "Console", confidence: "Possible", story: 2, calls: "ConsoleLogin", ip: "203.0.113.118",
			summary: "Six failed sign-ins and then one that worked, from a home network and without a second factor.", about: "Often a forgotten password. Without a second factor it cannot be told apart from guessing.", fix: "Ask Priya Nair whether it was them, and require MFA for console sign-in."},
		{rule: "NET-OPEN-01", title: "Database port opened to the internet", severity: "high", tactic: "Defense Evasion", technique: "T1562.007", actor: acct("user/priya.nair"), target: "sg-0b7e21c4", confidence: "Confirmed", story: 2, calls: "AuthorizeSecurityGroupIngress", ip: "203.0.113.118",
			summary: "Port 5432 of the security group sg-0b7e21c4 is open to every address.", about: "The replica of the orders database is behind it.", fix: "Remove the rule that opens port 5432 to every address from sg-0b7e21c4."},
		{rule: "RDS-PUBLIC-01", title: "Database made public", severity: "medium", tactic: "Impact", technique: "T1190", actor: acct("user/priya.nair"), target: "orders-replica", confidence: "Confirmed", story: 2, calls: "ModifyDBInstance", ip: "203.0.113.118",
			summary: "orders-replica got a public address three minutes after its port was opened.", about: "Together they make the database reachable from the internet.", fix: "Set orders-replica back to private."},
		{rule: "IAM-CHANGE-01", title: "Permissions changed outside of working hours", severity: "medium", tactic: "Privilege Escalation", technique: "T1098.003", actor: f.people[2].actor, target: "order-worker", confidence: "Possible", story: 3, calls: "CreatePolicyVersion AttachRolePolicy", ip: vpnIP,
			summary: "A policy was changed and attached to order-worker at 22:14.", about: "The person is an administrator and used the company network.", fix: "Ask Daniel Osei for the change request."},
		{rule: "KMS-POLICY-01", title: "Key policy changed", severity: "low", tactic: "Defense Evasion", technique: "T1562", actor: f.people[2].actor, target: "alias/orders", confidence: "Possible", story: 3, calls: "PutKeyPolicy", ip: vpnIP,
			summary: "The key policy of alias/orders was changed in the same session.", about: "The change gives order-worker the right to decrypt.", fix: "Ask Daniel Osei for the change request."},
		{rule: "ROOT-01", title: "Root user signed in", severity: "medium", tactic: "Initial Access", technique: "T1078.004", actor: acct("root"), target: "Console", confidence: "Confirmed", calls: "ConsoleLogin GetContactInformation",
			summary: "The root user signed in with MFA from the office and only looked at the contact data.", about: "The root user can do everything and should not be used day to day.", fix: "Confirm with the owner of the account that it was planned."},
		{rule: "KEY-AGE-01", title: "Access key is 412 days old", severity: "medium", tactic: "Credential Access", technique: "T1552.001", actor: acct("user/ci-deploy"), target: "AKIAEXAMPLECIDEPLOY1", confidence: "Confirmed", calls: "", summary: "The key of ci-deploy has never been replaced.", about: "The older a key, the more places it has been copied to.", fix: "Deactivate the access key of ci-deploy now and give the build a role instead of a key."},
		{rule: "KEY-AGE-01", title: "Access key is 233 days old", severity: "low", tactic: "Credential Access", technique: "T1552.001", actor: acct("user/tomas.reyes"), target: "AKIAEXAMPLEREYES0001", confidence: "Confirmed", calls: "", summary: "The key of tomas.reyes is older than 90 days.", about: "The older a key, the more places it has been copied to.", fix: "Replace the key, or let Tomas Reyes sign in with SSO instead."},
		{rule: "DENY-01", title: "Refused calls to KMS", severity: "low", tactic: "Discovery", technique: "T1087.004", actor: acct("user/tomas.reyes"), target: "kms.amazonaws.com", confidence: "Possible", refused: true, calls: "Decrypt", summary: "Decrypt was refused several times over the two weeks.", about: "Mostly a missing permission.", fix: "Give the user the permission it needs, or remove the call."},
		{rule: "DENY-01", title: "Refused calls to S3", severity: "low", tactic: "Discovery", technique: "T1087.004", actor: acct("user/marcus.bell"), target: "s3.amazonaws.com", confidence: "Possible", refused: true, calls: "GetBucketPolicy", summary: "GetBucketPolicy was refused several times.", about: "The console asks for it when a bucket is opened.", fix: "None."},
		{rule: "SSO-ADMIN-01", title: "Administrator role used through SSO", severity: "info", tactic: "Privilege Escalation", actor: f.people[2].actor, target: "PlatformAdmin", confidence: "Confirmed", calls: "ListRoles GetRole", summary: "Used on every working day, always from the company network.", about: "Listed so that you know who holds these rights.", fix: "None."},
		{rule: "XACCT-01", title: "Role used from another account", severity: "info", tactic: "Lateral Movement", technique: "T1199", actor: acct("role/datadog-integration"), target: "555010000001", confidence: "Confirmed", calls: "ListMetrics GetMetricData", summary: "Datadog reads metrics from its own account.", about: "The role only reads.", fix: "None.", expected: "Datadog is our monitoring provider, contract on file"},
		{rule: "XACCT-01", title: "Role used from another account", severity: "low", tactic: "Lateral Movement", technique: "T1199", actor: data + ":role/warehouse-loader", target: prod, confidence: "Confirmed", calls: "GetObject", summary: "The data account reads the nightly export.", about: "Both accounts belong to you.", fix: "None.", expected: "Nightly load into the warehouse"},
		{rule: "ECR-PUSH-01", title: "Container image pushed outside of the pipeline", severity: "low", tactic: "Execution", technique: "T1204.003", actor: acct("user/ci-deploy"), target: "aster/checkout", confidence: "Possible", calls: "PutImage", ip: buildIP, summary: "Images were pushed without a tag of the pipeline.", about: "Somebody who can push an image can run code in production.", fix: "Accept only signed images in production."},
	}
	impact := at{
		"1": at{"level": "Severe", "items": []at{{"impact": "Customer data left the company", "text": "86 export files with customer records were read by somebody from outside."}, {"impact": "Payment credentials exposed", "text": "The Stripe key and the password of the payments database were read."},
			{"impact": "Costs", "text": "Four large machines ran at about 130 dollars an hour until they were stopped."}, {"impact": "A gap in the logs", "text": "The trail was switched off, so later reads may be missing."}}},
		"2": at{"level": "High if confirmed", "items": []at{{"impact": "Orders database reachable", "text": "The replica could be reached from the internet for several days."}}},
		"3": at{"level": "Low", "items": []at{{"impact": "More rights than before", "text": "order-worker can decrypt with one more key."}}},
	}
	verdicts := at{
		"1": at{"verdict": "External compromise", "score": 97, "reasons": []string{"The key was used from an anonymising network that none of your people use.", "Within an hour a new administrator was created, logging was stopped and a whole bucket was read.", "None of it fits what this identity did in the days before."}},
		"2": at{"verdict": "Risky change or mistake", "score": 46, "reasons": []string{"The person usually works on these systems and in these hours.", "Nothing was read from the database afterwards."}},
		"3": at{"verdict": "Routine admin activity", "score": 12, "reasons": []string{"An administrator, on the company network, in one short session."}},
	}
	return f.store(ctx, db, t, casePlan{
		found: found, start: start, end: end, verdict: "Compromised", impact: impact, assessed: verdicts,
		reasons: []string{"A leaked access key was used from outside and led to a new administrator.", "Customer exports were read from a bucket and logging was switched off.", "Three secrets were read by an identity that did not exist the day before."},
		stories: []plot{{1, "Leaked build key, new administrator, customer data read", "critical", "Confirmed", []string{"Stolen access key"}, []string{intruder, second}},
			{2, "Database opened to the internet from a home network", "high", "Probable", []string{"Console sign-in"}, []string{"203.0.113.118"}}, {3, "Permissions changed in the evening", "medium", "Possible", []string{"SSO session"}, []string{vpnIP}}},
		risk:     []at{{"identity": acct("user/backup-sync"), "total": 96, "flagged": true, "stories": 1, "rules": 6}, {"identity": acct("user/ci-deploy"), "total": 91, "flagged": true, "stories": 1, "rules": 7}, {"identity": acct("role/data-export"), "total": 78, "flagged": true, "stories": 1, "rules": 1}, {"identity": acct("user/priya.nair"), "total": 44, "flagged": false, "stories": 1, "rules": 3}, {"identity": f.people[2].actor, "total": 17, "flagged": false, "stories": 1, "rules": 3}, {"identity": acct("root"), "total": 12, "flagged": false, "stories": 0, "rules": 1}, {"identity": acct("user/tomas.reyes"), "total": 7, "flagged": false, "stories": 0, "rules": 2}},
		accounts: []at{{"id": prod, "name": "aster-production"}, {"id": data, "name": "aster-data"}}, admins: []string{"AWSReservedSSO_PlatformAdmin_4c1e"},
		reviewed: map[string]string{"SSO-ADMIN-01": "Daniel Osei runs the platform team", "DENY-01|" + acct("user/marcus.bell"): "The console asks for this, no permission is needed"},
	})
}

func (w *world) partnerAccount(ctx context.Context, db *store.DB, t *store.Tenant) error {
	f := &caseFile{id: "c" + ids.Hash(t.ID, "case-2")[:10], name: "Data account, yearly review", rng: rand.New(rand.NewPCG(9, 3)), made: w.today.Add(-11 * day)}
	acct := func(s string) string { return data + ":" + s }
	f.people = []who{
		{actor: acct("role/warehouse-loader"), kind: "role session", nature: "non-human", uiType: "AssumedRole", origin: prod + ":role/data-export", ip: "10.44.2.9", agent: "aws-sdk-java/2.33", key: "ASIAEXAMPLEWAREHOUS1", session: "nightly-load", perDay: 22, from: 0, to: 5, account: data, region: "eu-central-1", calls: words("s3:GetObject !s3:PutObject glue:GetTable !glue:StartJobRun")},
		{actor: acct("user/loyalty-export"), kind: "IAM user", nature: "non-human", uiType: "IAMUser", ip: "198.51.100.201", agent: "Boto3/1.40", key: "AKIAEXAMPLELOYALTY01", perDay: 9, from: 3, to: 6, account: data, region: "eu-central-1", calls: words("s3:ListObjectsV2 s3:GetObject ?s3:ListBuckets")},
		{actor: acct("user/hana.suzuki"), kind: "IAM user", nature: "human", uiType: "IAMUser", ip: officeIP, agent: "Mozilla/5.0 Chrome/142.0", perDay: 6, from: 8, to: 17, account: data, region: "eu-central-1", calls: words("signin:ConsoleLogin athena:GetQueryResults !athena:StartQueryExecution glue:GetDatabases")},
	}
	end := w.today.Truncate(day).Add(-12 * day)
	start := end.Add(-29 * day)
	f.ordinary(start, end)
	return f.store(ctx, db, t, casePlan{
		start: start, end: end, verdict: "Needs review", pruned: true,
		reasons: []string{"Nothing high or critical. Two settings should be confirmed with their owners."},
		found: []*seen{
			{rule: "KEY-AGE-01", title: "Access key is 611 days old", severity: "medium", tactic: "Credential Access", technique: "T1552.001", actor: acct("user/loyalty-export"), target: "AKIAEXAMPLELOYALTY01", confidence: "Confirmed", summary: "The key of loyalty-export has never been replaced.", about: "The older a key, the more places it has been copied to.", fix: "Replace the key, or let the partner assume a role with an external ID."},
			{rule: "XACCT-01", title: "Role used from another account", severity: "low", tactic: "Lateral Movement", technique: "T1199", actor: acct("role/warehouse-loader"), target: prod, confidence: "Confirmed", calls: "StartJobRun", summary: "The production account starts the nightly load.", about: "Both accounts belong to you.", fix: "None."},
			{rule: "DENY-01", title: "Refused calls to S3", severity: "low", tactic: "Discovery", technique: "T1087.004", actor: acct("user/loyalty-export"), target: "s3.amazonaws.com", confidence: "Possible", refused: true, calls: "ListBuckets", summary: "ListBuckets was refused on several nights.", about: "The partner's tool asks for a list it does not need.", fix: "Ask the partner to name the bucket instead."},
			{rule: "CON-MFA-01", title: "Console sign-in without MFA", severity: "medium", tactic: "Initial Access", technique: "T1078.004", actor: acct("user/hana.suzuki"), target: "Console", confidence: "Confirmed", calls: "ConsoleLogin", summary: "All sign-ins of this user were without a second factor.", about: "A stolen password alone would be enough.", fix: "Require MFA for console sign-in, or move the user to SSO."},
		},
		accounts: []at{{"id": data, "name": "aster-data"}},
	})
}

// notReadYet has files that wait for "Read & analyse".
func (w *world) notReadYet(ctx context.Context, db *store.DB, t *store.Tenant) error {
	id := "c" + ids.Hash(t.ID, "case-3")[:10]
	return db.Tx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {awsca_cases} (case_id, name, created, settings) VALUES ($1,$2,$3,'{}')"), id, "Backup account, December", stamp(w.today.Add(-3*time.Hour))); err != nil {
			return err
		}
		for i := range 5 {
			d := w.today.Add(-time.Duration(i+1) * day)
			name := fmt.Sprintf("AWSLogs/555666777888/CloudTrail/eu-west-1/%s/555666777888_CloudTrail_eu-west-1_%sT0000Z_%s.json.gz", d.Format("2006/01/02"), d.Format("20060102"), ids.Hash(id, fmt.Sprint(i))[:16])
			if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {awsca_files} (case_id, rel_path, size, sha256, kind, status, new_events, uploaded_at) VALUES ($1,$2,$3,$4,'pending','uploaded',0,$5)"), id, name, 41_000+i*3_100, sum(name), stamp(w.today.Add(-2*time.Hour))); err != nil {
				return err
			}
		}
		return nil
	})
}

func sum(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

type plot struct {
	id                     int64
	title, severity, label string
	origins, ips           []string
}

type casePlan struct {
	found            []*seen
	stories          []plot
	start, end       time.Time
	verdict          string
	reasons          []string
	impact, assessed at
	risk, accounts   []at
	admins           []string
	reviewed         map[string]string // rule, or rule|actor
	pruned           bool              // only the events behind findings are kept
}

func (f *caseFile) store(ctx context.Context, db *store.DB, t *store.Tenant, p casePlan) error {
	slices.SortStableFunc(f.events, func(a, b *logged) int { return strings.Compare(a.at, b.at) })
	return db.Tx(ctx, func(tx pgx.Tx) error {
		put := func(table, cols string, args ...any) error {
			marks := make([]string, len(args))
			for i := range args {
				marks[i] = fmt.Sprintf("$%d", i+1)
			}
			if _, err := tx.Exec(ctx, t.Schema.SQL("INSERT INTO {"+table+"} ("+cols+") VALUES ("+strings.Join(marks, ",")+")"), args...); err != nil {
				return fmt.Errorf("%s: %w", table, err)
			}
			return nil
		}
		if err := put("awsca_cases", "case_id, name, created, settings", f.id, f.name, stamp(f.made), at{}); err != nil {
			return err
		}

		// the files: one per account, region and day, a digest per day, and what comes along with them
		type key struct{ account, region, day string }
		order, per := []key{}, map[key][]*logged{}
		for _, e := range f.events {
			k := key{e.account, e.region, e.at[:10]}
			if per[k] == nil {
				order = append(order, k)
			}
			per[k] = append(per[k], e)
		}
		file := func(path, kind, status string, size int, note any, events []*logged, account, region any) (int64, error) {
			var id int64
			var oldest, newest any
			if len(events) > 0 {
				oldest, newest = events[0].at, events[len(events)-1].at
			}
			err := tx.QueryRow(ctx, t.Schema.SQL("INSERT INTO {awsca_files} (case_id, rel_path, size, sha256, kind, status, note, records, new_events, rejected, account, region, oldest, newest, uploaded_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,0,$9,$10,$11,$12,$13) RETURNING id"),
				f.id, path, size, sum(path), kind, status, note, len(events), account, region, oldest, newest, stamp(f.made.Add(6*time.Minute))).Scan(&id)
			return id, err
		}
		days := map[string]bool{}
		for _, k := range order {
			compact := strings.ReplaceAll(k.day, "-", "")
			id, err := file(fmt.Sprintf("AWSLogs/%s/CloudTrail/%s/%s/%s_CloudTrail_%s_%sT2355Z_%s.json.gz", k.account, k.region, strings.ReplaceAll(k.day, "-", "/"), k.account, k.region, compact, ids.Hash(f.id, k.account, k.region, k.day)[:16]),
				"cloudtrail_trail", "parsed", 900+len(per[k])*310, nil, per[k], k.account, k.region)
			if err != nil {
				return err
			}
			for _, e := range per[k] {
				e.file = id
			}
			if !days[k.day] {
				days[k.day] = true
				id, err := file(fmt.Sprintf("AWSLogs/%s/CloudTrail-Digest/eu-west-1/%s/%s_CloudTrail-Digest_eu-west-1_%sT2355Z.json.gz", k.account, strings.ReplaceAll(k.day, "-", "/"), k.account, compact), "cloudtrail_digest", "parsed", 1240, nil, nil, k.account, "eu-west-1")
				if err != nil {
					return err
				}
				if err := put("awsca_digests", "case_id, file_id, account, region, digest_start, digest_end", f.id, id, k.account, "eu-west-1", k.day+"T00:00:00Z", k.day+"T23:59:59Z"); err != nil {
					return err
				}
			}
		}
		for _, x := range [][4]string{{"event_history.csv", "cloudtrail_csv", "duplicate", "every event is already in the case"}, {"iam/credential-report.csv", "iam_credential_report", "stored", ""}, {"readme.txt", "unknown", "skipped", "not a supported log type"}, {"flow/vpc-flow-2.log.gz", "vpc_flow_log", "error", "the archive ends early"}} {
			var note any
			if x[3] != "" {
				note = x[3]
			}
			if _, err := file(x[0], x[1], x[2], 2_400+len(x[0])*911, note, nil, nil, nil); err != nil {
				return err
			}
		}

		// what was found, with the events behind it
		counts, stats := map[string]int{}, map[string]*seen{}
		kept := map[string]bool{}
		slices.SortStableFunc(p.found, func(a, b *seen) int { return int(caseGuide[b.severity] - caseGuide[a.severity]) })
		for i, s := range p.found {
			s.id = int64(i + 1)
			names := strings.Fields(s.calls)
			for _, e := range f.events {
				if e.actor == s.actor && slices.Contains(names, e.name) && (s.ip == "" || e.ip == s.ip) && (!s.refused || e.code != "") {
					s.events = append(s.events, e)
				}
			}
			var evidence, ips, keys, sessions []string
			once := func(l *[]string, v string) {
				if v != "" && !slices.Contains(*l, v) {
					*l = append(*l, v)
				}
			}
			first, last := stamp(p.start), stamp(p.end)
			for j, e := range s.events {
				if j == 0 {
					first = e.at
				}
				last = e.at
				evidence, kept[e.id] = append(evidence, e.id), true
				once(&ips, e.ip)
				once(&keys, e.key)
				once(&sessions, e.session)
			}
			facts := at{}
			for k, v := range s.facts {
				facts[k] = v
			}
			origin := s.actor
			for _, q := range f.people {
				if q.actor == s.actor && q.origin != "" {
					origin = q.origin
				}
			}
			if s.expected != "" {
				facts["review"] = at{"status": "allowlisted", "note": s.expected}
			} else {
				counts[s.severity]++
			}
			var story, technique any
			if s.story > 0 {
				story = s.story
			}
			if s.technique != "" {
				technique = s.technique
			}
			refused := 0
			if s.refused {
				refused = 1
			}
			if err := put("awsca_findings", "case_id, id, rule_id, title, severity, sev, tactic, technique, actor, grp, first, last, count, confidence, attempted, summary, description, remediation, source, evidence, ips, keys, sessions, details, origin, story_id",
				f.id, s.id, s.rule, s.title, s.severity, caseGuide[s.severity], s.tactic, technique, s.actor, s.target, first, last, max(1, len(s.events)), s.confidence, refused, s.summary, s.about, s.fix,
				map[bool]string{true: "cloudtrail", false: "iam_credential_report"}[s.calls != ""], jsonOf(evidence), jsonOf(ips), jsonOf(keys), jsonOf(sessions), jsonOf(facts), origin, story); err != nil {
				return err
			}
			if q := stats[s.actor]; q == nil || caseGuide[s.severity] > caseGuide[q.severity] {
				stats[s.actor] = s
			}
			for k, note := range p.reviewed {
				if k == s.rule || k == s.rule+"|"+s.actor {
					counts[s.severity]--
					if err := put("awsca_review", "case_id, fkey, status, note, updated", f.id, s.rule+"|"+s.actor+"|"+s.target, "benign", note, stamp(f.made.Add(5*time.Hour))); err != nil {
						return err
					}
				}
			}
		}
		for _, x := range p.found {
			if x.expected != "" {
				if err := put("awsca_allowlist", "case_id, rule_id, actor, ip, note, created", f.id, x.rule, x.actor, "", x.expected, stamp(f.made.Add(4*time.Hour))); err != nil {
					return err
				}
			}
		}
		for _, s := range p.stories {
			var steps []at
			var tactics, actors []string
			first, last := "~", ""
			parts := []*seen{}
			for _, x := range p.found {
				if x.story == s.id {
					parts = append(parts, x)
				}
			}
			slices.SortStableFunc(parts, func(a, b *seen) int { return strings.Compare(a.events[0].at, b.events[0].at) })
			for _, x := range parts {
				from, to := x.events[0].at, x.events[len(x.events)-1].at
				first, last = min(first, from), max(last, to)
				steps = append(steps, at{"time": from, "tactic": x.tactic, "title": x.title, "summary": x.summary, "severity": x.severity, "finding_id": x.id})
				if !slices.Contains(tactics, x.tactic) {
					tactics = append(tactics, x.tactic)
				}
				if !slices.Contains(actors, x.actor) {
					actors = append(actors, x.actor)
				}
			}
			if err := put("awsca_stories", "case_id, id, title, severity, label, tactics, origins, actors, ips, first, last, steps", f.id, s.id, s.title, s.severity, s.label, jsonOf(tactics), jsonOf(s.origins), jsonOf(actors), jsonOf(s.ips), first, last, jsonOf(steps)); err != nil {
				return err
			}
		}

		// the identities, counted over every event
		human := 0
		for _, q := range f.people {
			var first, last any
			var n, errs int
			ips, keys, sessions, services := map[string]bool{}, map[string]bool{}, map[string]bool{}, map[string]bool{}
			for _, e := range f.events {
				if e.actor != q.actor {
					continue
				}
				if n++; first == nil {
					first = e.at
				}
				last = e.at
				if e.code != "" {
					errs++
				}
				ips[e.ip], services[e.source] = true, true
				if e.key != "" {
					keys[e.key] = true
				}
				if e.session != "" {
					sessions[e.session] = true
				}
			}
			if q.nature == "human" {
				human++
			}
			found, worst := 0, any(nil)
			for _, x := range p.found {
				if x.actor == q.actor {
					found++
				}
			}
			if x := stats[q.actor]; x != nil {
				worst = x.severity
			}
			origin := q.origin
			if origin == "" {
				origin = q.actor
			}
			if err := put("awsca_identities", "case_id, actor, kind, nature, ui_type, first, last, events, errors, ips, keys, sessions, services, top_ua, findings, max_severity, origin",
				f.id, q.actor, q.kind, q.nature, q.uiType, first, last, n, errs, len(ips), len(keys), len(sessions), len(services), q.agent, found, worst, origin); err != nil {
				return err
			}
		}

		// the events, all of them or only those behind the findings
		type rows = [][]any
		all := rows{}
		for i, e := range f.events {
			if p.pruned && !kept[e.id] {
				continue
			}
			null := func(s string) any {
				if s == "" {
					return nil
				}
				return s
			}
			ro := 1
			if e.write {
				ro = 0
			}
			all = append(all, []any{f.id, e.id, i + 1, e.at, e.source, e.name, e.region, e.ip, e.agent, null(e.code), null(e.message), ro, "AwsApiCall", e.category, 1, e.account, e.uiType, "arn:aws:iam::" + e.actor, null(e.key), null(e.session), e.actor, 0, 1, e.file, e.record()})
		}
		cols := strings.Split("case_id event_id rowid event_time event_source event_name aws_region source_ip user_agent error_code error_message read_only event_type event_category management_event recipient_account ui_type ui_arn access_key_id session_name actor partial sources file_id raw", " ")
		if _, err := tx.CopyFrom(ctx, pgx.Identifier{t.Schema.String(), "awsca_events"}, cols, pgx.CopyFromRows(all)); err != nil {
			return fmt.Errorf("awsca_events: %w", err)
		}

		// and what the analysis says about it all
		verdicts := map[string]int{}
		for _, v := range p.assessed {
			verdicts[v.(at)["verdict"].(string)]++
		}
		analysis := at{"ran_at": stamp(f.made.Add(20 * time.Minute)), "verdict": p.verdict, "reasons": p.reasons, "counts": counts, "stories": len(p.stories), "events_analyzed": len(f.events), "set_aside": len(p.reviewed), "rules": 214, "seconds": 6.4, "review_rev": 1,
			"identities": at{"total": len(f.people), "human": human, "non_human": len(f.people) - human}, "accounts": at{"in_logs": p.accounts}, "story_impact": p.impact, "story_assessment": p.assessed, "assessment_counts": verdicts, "identity_risk": p.risk}
		settings := at{"analysis": jsonOf(analysis), "review_rev": "1", "our_accounts": jsonOf(p.accounts), "known_admins": jsonOf(p.admins)}
		if p.pruned {
			settings["pruned"] = jsonOf(at{"at": stamp(f.made.Add(21 * time.Minute)), "summary": f.counted()})
		}
		_, err := tx.Exec(ctx, t.Schema.SQL("UPDATE {awsca_cases} SET settings = $2 WHERE case_id = $1"), f.id, settings)
		return err
	})
}

// counted is the overview over every event, as the service writes it down
// before it deletes most of them.
func (f *caseFile) counted() at {
	type n struct {
		V string `json:"v"`
		N int    `json:"n"`
	}
	by := func(of func(*logged) string) []n {
		m, out := map[string]int{}, []n{}
		for _, e := range f.events {
			if v := of(e); v != "" {
				m[v]++
			}
		}
		for v, c := range m {
			out = append(out, n{v, c})
		}
		slices.SortFunc(out, func(a, b n) int {
			if a.N != b.N {
				return b.N - a.N
			}
			return strings.Compare(a.V, b.V)
		})
		return out
	}
	errs, objects := 0, 0
	for _, e := range f.events {
		if e.code != "" {
			errs++
		}
		if e.category == "Data" {
			objects++
		}
	}
	daily := []at{}
	days := by(func(e *logged) string { return e.at[:10] })
	slices.SortFunc(days, func(a, b n) int { return strings.Compare(a.V, b.V) })
	for _, d := range days {
		daily = append(daily, at{"day": d.V, "n": d.N})
	}
	return at{"events": len(f.events), "errors": errs, "first": f.events[0].at, "last": f.events[len(f.events)-1].at, "days_total": len(days), "gap_days": []string{}, "distinct_actors": len(f.people),
		"identity_types": by(func(e *logged) string { return e.uiType }), "accounts": by(func(e *logged) string { return e.account }), "regions": by(func(e *logged) string { return e.region }),
		"top_actors": by(func(e *logged) string { return e.actor }), "top_event_sources": by(func(e *logged) string { return e.source }), "top_ips": by(func(e *logged) string { return e.ip }), "top_errors": by(func(e *logged) string { return e.code }),
		"daily": daily, "by_source": at{"trail": len(f.events), "event_history": 0, "export": 0}, "categories": at{"Management": len(f.events) - objects, "Data": objects}}
}
