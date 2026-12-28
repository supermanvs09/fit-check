// Package demo builds an example company. Its objects are invented, and
// marked as example data. Everything computed from them is real: the package
// plays ninety days of changes and lets the normal collector code, posture
// engine and behaviour learning run on each of those days.
package demo

import (
	"fmt"
	"hash/fnv"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/ids"
	"github.com/deepalgorithms/nhi/internal/ingest"
)

type ident struct {
	ingest.Principal
	live    bool // does something every day
	profile *profile
}

type profile struct {
	calls     int // on a normal day
	actions   []string
	resources []string
	net, land string
	office    bool // only on working days, in the daytime
	agent     string
}

type cred struct {
	ingest.Credential
	live bool
}

type conn struct {
	key, platform, scopeType, scope, name, env, place, endpoint, access string
	id                                                                  string
	idents                                                              map[string]*ident
	creds                                                               map[string]*cred
	roles                                                               map[string]*ingest.Role
	groups                                                              map[string]*ingest.Group
	assign                                                              map[string]ingest.Assignment
	ents                                                                map[string]ingest.Entitlement
	binds                                                               map[string]ingest.Binding
	res                                                                 map[string]ingest.Resource
	order                                                               []string
}

type world struct {
	start time.Time // the first day
	today time.Time // the moment the demo is made
	now   time.Time // the day being played
	day   int       // 0 is today, -90 the first
	rng   *rand.Rand
	conns []*conn
	by    map[string]*conn
	leaks []leak
	debts map[int][]debt
	who   map[string]string // native id -> person who changed it, today
}

type leak struct {
	cred, repo, file, branch, host, kind, commit, mail string
	line, day                                          int
	fixed                                              int // day it was fixed, 1 when it was not
	decision, note                                     string
	history                                            bool
	verification                                       string
}

func (w *world) ago(days float64) *time.Time {
	t := w.now.Add(-time.Duration(days * 24 * float64(time.Hour)))
	return &t
}

func (w *world) in(days int) *time.Time { t := w.now.AddDate(0, 0, days); return &t }

func (w *world) add(key, platform, scopeType, scope, name, env, place, endpoint, access string) *conn {
	c := &conn{key: key, platform: platform, scopeType: scopeType, scope: scope, name: name, env: env, place: place, endpoint: endpoint, access: access,
		idents: map[string]*ident{}, creds: map[string]*cred{}, roles: map[string]*ingest.Role{}, groups: map[string]*ingest.Group{}, assign: map[string]ingest.Assignment{},
		ents: map[string]ingest.Entitlement{}, binds: map[string]ingest.Binding{}, res: map[string]ingest.Resource{}}
	w.conns = append(w.conns, c)
	w.by[key] = c
	return c
}

// p adds an identity. age and idle are days; idle 0 means busy every day.
func (w *world) p(c *conn, native, name, typ, team string, age, idle float64, f ingest.Facts) *ident {
	x := &ident{Principal: ingest.Principal{Native: native, Name: name, Type: typ, OwnerTeam: team, Environment: c.env, Region: c.place, Created: w.ago(age), Facts: f, Source: source[c.platform]}}
	if idle == 0 {
		x.live = true
	} else if idle > 0 {
		x.Active = w.ago(idle)
	}
	if team != "" {
		x.Owner = lead[team]
	}
	c.idents[native] = x
	c.order = append(c.order, native)
	return x
}

func (x *ident) does(calls int, net, land string, office bool, agent string, resources []string, actions ...string) *ident {
	x.profile = &profile{calls: calls, actions: actions, resources: resources, net: net, land: land, office: office, agent: agent}
	return x
}

func (w *world) k(c *conn, owner, native, name, typ, store string, age, idle, rotated float64) *cred {
	x := &cred{Credential: ingest.Credential{Native: native, Name: name, Type: typ, Principal: owner, Store: store, Created: w.ago(age), LongLived: true, Region: c.place, Fingerprint: ids.Hash("example", c.key, typ, native)}}
	if idle == 0 {
		x.live = true
	} else if idle > 0 {
		x.Used = w.ago(idle)
	}
	if rotated > 0 {
		x.Rotated = w.ago(rotated)
	}
	c.creds[typ+native] = x
	return x
}

func (c *conn) role(native, name, typ string, admin bool) {
	c.roles[native] = &ingest.Role{Native: native, Name: name, Type: typ, Admin: admin, Builtin: admin, Scope: c.scope}
}

func (c *conn) give(role string, principals ...string) {
	for _, p := range principals {
		c.assign[role+p] = ingest.Assignment{Role: role, Principal: p, Scope: c.scope}
	}
}

// can writes one rule. idle is the days since it was last used, -1 when unknown.
func (w *world) can(c *conn, holder, source, ref string, idle float64, actions, targets []string) {
	e := ingest.Entitlement{Source: source, Ref: ref, Actions: actions, Target: targets}
	if c.roles[holder] != nil {
		e.Role = holder
	} else {
		e.Principal = holder
	}
	if idle >= 0 {
		e.Used = w.ago(idle)
	}
	if len(actions) == 1 && actions[0] == "*" && len(targets) == 1 && targets[0] == "*" {
		e.Admin = true
	}
	c.ents[holder+ref] = e
}

func (w *world) app(c *conn, principal, typ, kind string, workloads ...string) {
	for _, a := range workloads {
		c.binds[principal+typ+a] = ingest.Binding{Principal: principal, Type: typ, Workload: a, Kind: kind, Used: w.ago(0.1), Sessions: int64(40 + num(a)%900)}
	}
}

func num(s string) int {
	h := fnv.New32a()
	_, _ = h.Write([]byte(s))
	return int(h.Sum32() >> 1)
}

func l(s string) []string { return strings.Fields(s) }

var source = map[string]string{"aws": "iam", "entra": "entra_directory", "okta": "okta_directory", "ping": "pingone_directory", "kubernetes": "etcd", "kong": "kong_db", "jenkins": "jenkins", "vault": "vault_identity", "github": "github", "kafka": "kafka_acl", "postgres": "pg_authid", "rabbitmq": "rabbitmq"}

var lead = map[string]string{"Payments": "maya.lindqvist@aster.example", "Storefront": "tomas.reyes@aster.example", "Platform": "priya.nair@aster.example", "Data": "jonas.weber@aster.example",
	"Security": "elena.rossi@aster.example", "Logistics": "omar.haddad@aster.example", "Marketing": "chloe.martin@aster.example", "Finance": "daniel.osei@aster.example"}

type person struct {
	name, mail, team string
	enabled          bool
	idle             float64
	mfa              bool
}

var people = []person{
	{"Maya Lindqvist", "maya.lindqvist@aster.example", "Payments", true, 0.2, true}, {"Tomas Reyes", "tomas.reyes@aster.example", "Storefront", true, 0.4, true}, {"Priya Nair", "priya.nair@aster.example", "Platform", true, 0.1, true},
	{"Jonas Weber", "jonas.weber@aster.example", "Data", true, 1, true}, {"Elena Rossi", "elena.rossi@aster.example", "Security", true, 0.1, true}, {"Omar Haddad", "omar.haddad@aster.example", "Logistics", false, 41, true},
	{"Chloe Martin", "chloe.martin@aster.example", "Marketing", true, 3, false}, {"Daniel Osei", "daniel.osei@aster.example", "Finance", true, 2, true}, {"Hana Suzuki", "hana.suzuki@aster.example", "Payments", true, 0.3, true},
	{"Luca Bianchi", "luca.bianchi@aster.example", "Platform", true, 0.2, true}, {"Ines Duarte", "ines.duarte@aster.example", "Storefront", true, 0.6, true}, {"Viktor Novak", "viktor.novak@aster.example", "Platform", true, 0.5, true},
	{"Sofia Andersson", "sofia.andersson@aster.example", "Data", true, 5, false}, {"Marcus Bell", "marcus.bell@aster.example", "Logistics", true, 1, true}, {"Aisha Khan", "aisha.khan@aster.example", "Security", true, 0.2, true},
	{"Pieter de Vries", "pieter.devries@aster.example", "Finance", true, 124, false}, {"Grace Okafor", "grace.okafor@aster.example", "Marketing", true, 0.8, true}, {"Nils Berg", "nils.berg@aster.example", "Platform", false, 96, true},
}

const (
	prod = "111122223333"
	data = "444455556666"
)

func arn(acc, kind, name string) string { return "arn:aws:iam::" + acc + ":" + kind + "/" + name }

func newWorld(today time.Time) *world {
	w := &world{today: today, by: map[string]*conn{}, rng: rand.New(rand.NewPCG(7, 11)), day: -90, who: map[string]string{}}
	w.now = today.AddDate(0, 0, -90)
	w.start = w.now
	w.aws()
	w.directories()
	w.workloads()
	w.trust()
	w.delivery()
	w.stores()
	return w
}

// trust says for every role of AWS which services may take it, as its trust
// policy does.
func (w *world) trust() {
	for _, c := range w.conns {
		for native, r := range c.idents {
			if r.Type != "aws_iam_role" || r.Facts["trusted_services"] != nil {
				continue
			}
			by := []any{}
			for _, b := range c.binds {
				if s := map[string]string{"aws_lambda": "lambda", "aws_ecs_task": "ecs-tasks", "aws_ec2_instance": "ec2", "aws_codebuild_project": "codebuild"}[b.Kind]; b.Principal == native && s != "" && !slices.Contains(by, any(s+".amazonaws.com")) {
					by = append(by, s+".amazonaws.com")
				}
			}
			r.Facts["trusted_services"] = by
		}
	}
}

func (w *world) aws() {
	c := w.add("aws-prod", "aws", "account", prod, "Production", "production", "eu-west-1", "https://sts.amazonaws.com", "env:NHI_READER_ASTER__AWS_PRODUCTION")
	d := w.add("aws-data", "aws", "account", data, "Data platform", "production", "eu-central-1", "https://sts.amazonaws.com", "env:NHI_READER_ASTER__AWS_DATA")
	role := func(c *conn, acc, name, team string, age, idle float64) *ident {
		return w.p(c, arn(acc, "role", name), name, "aws_iam_role", team, age, idle, ingest.Facts{"max_session_hours": 1})
	}
	app := func(c *conn, acc, kind, name, typ, team string, age float64, r string, f ingest.Facts) *ident {
		n := fmt.Sprintf("arn:aws:%s:%s:%s:%s", map[string]string{"aws_lambda": "lambda", "aws_ecs_task": "ecs", "aws_ec2_instance": "ec2", "aws_codebuild_project": "codebuild"}[typ], c.place, acc, kind+name)
		x := w.p(c, n, name, typ, team, age, 0, f)
		w.app(c, arn(acc, "role", r), "aws_workload_role", typ, n)
		return x
	}
	s3 := func(b string) string { return "arn:aws:s3:::" + b }
	tbl := func(t string) string { return "arn:aws:dynamodb:eu-west-1:" + prod + ":table/" + t }

	role(c, prod, "payments-api", "Payments", 640, 0).does(46, "10.20.4", "IE", false, "aws-sdk-go-v2/1.36", []string{tbl("payments"), "payments-events"}, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "sqs:SendMessage", "kms:Decrypt")
	w.can(c, arn(prod, "role", "payments-api"), "aws_inline_policy", "payments-table", 0.1, l("dynamodb:GetItem dynamodb:PutItem dynamodb:Query"), []string{tbl("payments")})
	w.can(c, arn(prod, "role", "payments-api"), "aws_inline_policy", "payments-queue", 0.1, l("sqs:SendMessage kms:Decrypt"), []string{"arn:aws:sqs:eu-west-1:" + prod + ":payments-events", "arn:aws:kms:eu-west-1:" + prod + ":key/payments"})
	w.can(c, arn(prod, "role", "payments-api"), "aws_inline_policy", "read-own-secrets", 0.3, l("secretsmanager:GetSecretValue"), []string{"arn:aws:secretsmanager:eu-west-1:" + prod + ":secret:payments/*"})

	role(c, prod, "checkout-web", "Storefront", 610, 0).does(38, "10.20.6", "IE", false, "aws-sdk-js/3.700", []string{tbl("carts"), "checkout-events"}, "dynamodb:GetItem", "dynamodb:UpdateItem", "sqs:SendMessage")
	w.can(c, arn(prod, "role", "checkout-web"), "aws_inline_policy", "carts", 0.1, l("dynamodb:GetItem dynamodb:UpdateItem sqs:SendMessage"), []string{tbl("carts"), "arn:aws:sqs:eu-west-1:" + prod + ":checkout-events"})
	w.can(c, arn(prod, "role", "checkout-web"), "aws_managed_policy", "AmazonS3FullAccess", 210, l("s3:*"), []string{"*"})

	role(c, prod, "order-worker", "Logistics", 540, 0).does(52, "10.20.8", "IE", false, "Boto3/1.35", []string{tbl("orders"), "order-events", s3("aster-order-documents")}, "sqs:ReceiveMessage", "sqs:DeleteMessage", "dynamodb:PutItem", "s3:PutObject")
	w.can(c, arn(prod, "role", "order-worker"), "aws_inline_policy", "orders", 0.1, l("sqs:ReceiveMessage sqs:DeleteMessage dynamodb:PutItem s3:PutObject"), []string{"arn:aws:sqs:eu-west-1:" + prod + ":order-events", tbl("orders"), s3("aster-order-documents/*")})

	role(c, prod, "platform-shared", "", 980, 0).does(60, "10.20.12", "IE", false, "Boto3/1.28", []string{s3("aster-assets"), tbl("sessions")}, "s3:GetObject", "s3:PutObject", "dynamodb:GetItem", "logs:PutLogEvents")
	w.can(c, arn(prod, "role", "platform-shared"), "aws_managed_policy", "AmazonDynamoDBFullAccess", 0.2, l("dynamodb:*"), []string{"*"})
	w.can(c, arn(prod, "role", "platform-shared"), "aws_managed_policy", "AmazonS3FullAccess", 0.2, l("s3:*"), []string{"*"})

	role(c, prod, "github-actions-deploy", "Platform", 420, 0).does(24, "140.82.112", "US", true, "aws-cli/2.22", []string{"checkout-web", "payments-api"}, "ecs:UpdateService", "ecs:RegisterTaskDefinition", "ecr:PutImage", "iam:PassRole")
	w.can(c, arn(prod, "role", "github-actions-deploy"), "aws_inline_policy", "deploy", 0.4, l("ecs:UpdateService ecs:RegisterTaskDefinition ecr:PutImage lambda:UpdateFunctionCode"), []string{"*"})
	w.can(c, arn(prod, "role", "github-actions-deploy"), "aws_managed_policy", "AmazonECS_FullAccess", 0.4, l("iam:PassRole ecs:RunTask ecs:CreateService lambda:CreateFunction ec2:RunInstances autoscaling:CreateAutoScalingGroup"), []string{"*"})
	c.binds["gh"] = ingest.Binding{Principal: arn(prod, "role", "github-actions-deploy"), Type: "aws_trust", Issuer: "https://token.actions.githubusercontent.com", Subject: "repo:aster-retail/*", Used: w.ago(0.3), Sessions: 1840}

	old := role(c, prod, "legacy-admin", "", 1460, 168)
	old.Privileged, old.Facts["trusted_services"] = true, []any{"ec2.amazonaws.com"}
	w.can(c, arn(prod, "role", "legacy-admin"), "aws_managed_policy", "AdministratorAccess", 168, l("*"), l("*"))

	role(c, prod, "datadog-integration", "Platform", 700, 0).does(30, "3.94.88", "US", false, "Datadog", nil, "cloudwatch:GetMetricData", "ec2:DescribeInstances", "tag:GetResources")
	w.can(c, arn(prod, "role", "datadog-integration"), "aws_managed_policy", "DatadogReadOnly", 0.1, l("cloudwatch:Get* cloudwatch:List* ec2:Describe* tag:Get*"), l("*"))
	c.binds["dd"] = ingest.Binding{Principal: arn(prod, "role", "datadog-integration"), Type: "aws_trust", Trust: ingest.Facts{"account": "555010000001", "external_id": true}, Used: w.ago(0.1), Sessions: 9200}

	role(c, prod, "loyalty-export", "Marketing", 390, 0).does(9, "52.18.40", "IE", true, "snowflake-connector", []string{s3("aster-loyalty-export")}, "s3:GetObject", "s3:ListBucket")
	w.can(c, arn(prod, "role", "loyalty-export"), "aws_inline_policy", "read-export", 0.4, l("s3:GetObject s3:ListBucket"), []string{s3("aster-loyalty-export"), s3("aster-loyalty-export/*")})
	c.binds["sf"] = ingest.Binding{Principal: arn(prod, "role", "loyalty-export"), Type: "aws_trust", Trust: ingest.Facts{"account": "555010000002", "external_id": false}, Used: w.ago(0.4), Sessions: 310}

	role(c, prod, "partner-feed", "Logistics", 230, 0).does(12, "34.250.7", "IE", true, "aws-sdk-java/2.29", []string{s3("aster-partner-feed")}, "s3:GetObject", "s3:PutObject")
	w.can(c, arn(prod, "role", "partner-feed"), "aws_inline_policy", "partner-bucket", 0.4, l("s3:GetObject s3:PutObject"), []string{s3("aster-partner-feed/*")})

	role(c, prod, "support-tools", "Storefront", 330, 0).does(14, "10.20.30", "IE", true, "aws-sdk-js/3.600", []string{tbl("customers")}, "dynamodb:Query", "dynamodb:GetItem", "ses:SendEmail")
	w.can(c, arn(prod, "role", "support-tools"), "aws_inline_policy", "customer-lookup", 0.3, l("dynamodb:Query dynamodb:GetItem ses:SendEmail"), []string{tbl("customers"), "arn:aws:ses:eu-west-1:" + prod + ":identity/aster.example"})
	w.can(c, arn(prod, "role", "support-tools"), "aws_inline_policy", "manage-own-role", 140, l("iam:AttachRolePolicy iam:PutRolePolicy"), []string{arn(prod, "role", "support-*")})

	role(c, prod, "nightly-backup", "Platform", 720, 0).does(8, "10.20.40", "IE", false, "aws-sdk-go/1.55", []string{s3("aster-backups"), "orders-db"}, "rds:CreateDBSnapshot", "s3:PutObject", "kms:GenerateDataKey")
	w.can(c, arn(prod, "role", "nightly-backup"), "aws_inline_policy", "backup", 0.3, l("rds:CreateDBSnapshot s3:PutObject kms:GenerateDataKey"), []string{"arn:aws:rds:eu-west-1:" + prod + ":db:orders-db", s3("aster-backups/*"), "arn:aws:kms:eu-west-1:" + prod + ":key/backups"})
	role(c, prod, "image-resizer", "Storefront", 300, 0).does(34, "10.20.6", "IE", false, "aws-sdk-js/3.700", []string{s3("aster-assets")}, "s3:GetObject", "s3:PutObject")
	w.can(c, arn(prod, "role", "image-resizer"), "aws_inline_policy", "assets", 0.1, l("s3:GetObject s3:PutObject"), []string{s3("aster-assets/*")})
	role(c, prod, "notifications", "Marketing", 270, 0).does(18, "10.20.9", "IE", false, "Boto3/1.35", nil, "ses:SendEmail", "sns:Publish")
	w.can(c, arn(prod, "role", "notifications"), "aws_inline_policy", "send", 0.1, l("ses:SendEmail sns:Publish"), []string{"arn:aws:ses:eu-west-1:" + prod + ":identity/aster.example", "arn:aws:sns:eu-west-1:" + prod + ":customer-notices"})

	user := func(c *conn, acc, name, team string, age, idle float64) *ident {
		return w.p(c, arn(acc, "user", name), name, "aws_iam_user", team, age, idle, ingest.Facts{"console_access": false})
	}
	user(c, prod, "svc-jenkins-deploy", "Platform", 1120, 0).does(26, "10.20.50", "IE", true, "aws-cli/2.15", []string{s3("aster-releases"), "checkout-web"}, "s3:PutObject", "cloudfront:CreateInvalidation", "ecs:UpdateService")
	w.can(c, arn(prod, "user", "svc-jenkins-deploy"), "aws_inline_policy", "release", 0.4, l("s3:PutObject cloudfront:CreateInvalidation ecs:UpdateService"), []string{s3("aster-releases/*"), "arn:aws:ecs:eu-west-1:" + prod + ":service/web/*"})
	w.can(c, arn(prod, "user", "svc-jenkins-deploy"), "aws_managed_policy", "SecretsManagerReadWrite", 120, l("secretsmanager:GetSecretValue secretsmanager:PutSecretValue"), l("*"))
	w.k(c, arn(prod, "user", "svc-jenkins-deploy"), "AKIAEXAMPLEJENKINS01", "AKIAEXAMPLEJENKINS01", "aws_access_key", "aws_iam", 812, 0, 0)
	w.k(c, arn(prod, "user", "svc-jenkins-deploy"), "AKIAEXAMPLEJENKINS02", "AKIAEXAMPLEJENKINS02", "aws_access_key", "aws_iam", 240, 131, 0)
	user(c, prod, "svc-terraform", "Platform", 890, 0).does(16, "10.20.50", "IE", true, "Terraform/1.10", nil, "iam:GetRole", "ec2:DescribeVpcs", "s3:GetBucketPolicy", "iam:CreateRole").Privileged = true
	w.can(c, arn(prod, "user", "svc-terraform"), "aws_managed_policy", "AdministratorAccess", 0.5, l("*"), l("*"))
	w.k(c, arn(prod, "user", "svc-terraform"), "AKIAEXAMPLETERRAFORM", "AKIAEXAMPLETERRAFORM", "aws_access_key", "aws_iam", 420, 0, 0)
	user(c, prod, "svc-report-mailer", "Finance", 760, 0).does(5, "10.20.33", "IE", true, "Boto3/1.26", nil, "ses:SendRawEmail")
	w.can(c, arn(prod, "user", "svc-report-mailer"), "aws_inline_policy", "mail", 0.4, l("ses:SendRawEmail"), []string{"arn:aws:ses:eu-west-1:" + prod + ":identity/aster.example"})
	w.k(c, arn(prod, "user", "svc-report-mailer"), "AKIAEXAMPLEMAILER001", "AKIAEXAMPLEMAILER001", "aws_access_key", "aws_iam", 151, 0, 0)
	user(c, prod, "svc-legacy-sftp", "Logistics", 1500, 204)
	w.can(c, arn(prod, "user", "svc-legacy-sftp"), "aws_managed_policy", "AmazonS3FullAccess", 204, l("s3:*"), l("*"))
	w.k(c, arn(prod, "user", "svc-legacy-sftp"), "AKIAEXAMPLESFTP00001", "AKIAEXAMPLESFTP00001", "aws_access_key", "aws_iam", 1500, 204, 0)

	app(c, prod, "task/", "payments-api", "aws_ecs_task", "Payments", 500, "payments-api", nil)
	app(c, prod, "task/", "checkout-web", "aws_ecs_task", "Storefront", 500, "checkout-web", nil)
	app(c, prod, "task/", "order-worker", "aws_ecs_task", "Logistics", 480, "order-worker", nil)
	app(c, prod, "function:", "image-resizer", "aws_lambda", "Storefront", 300, "image-resizer", ingest.Facts{"runtime": "nodejs22.x"})
	app(c, prod, "function:", "customer-notices", "aws_lambda", "Marketing", 270, "notifications", ingest.Facts{"runtime": "python3.13"})
	app(c, prod, "function:", "nightly-backup", "aws_lambda", "Platform", 600, "nightly-backup", ingest.Facts{"runtime": "provided.al2023"})
	app(c, prod, "instance/", "i-0a41c9e27b0d3f115", "aws_ec2_instance", "Storefront", 330, "support-tools", ingest.Facts{"imds_v2_required": false, "instance_id": "i-0a41c9e27b0d3f115"}).Name = "support-console"
	for _, a := range [][2]string{{"session-cleaner", "Platform"}, {"asset-sync", "Storefront"}, {"catalog-import", "Logistics"}, {"price-feed", ""}, {"stock-alerts", "Logistics"}} {
		app(c, prod, "function:", a[0], "aws_lambda", a[1], 700, "platform-shared", ingest.Facts{"runtime": "python3.12"})
	}
	app(c, prod, "instance/", "i-07d1f4b2c98a6e034", "aws_ec2_instance", "", 980, "platform-shared", ingest.Facts{"imds_v2_required": false, "instance_id": "i-07d1f4b2c98a6e034"}).Name = "bastion-old"
	app(c, prod, "project/", "web-build", "aws_codebuild_project", "Platform", 400, "github-actions-deploy", nil)

	sec := func(c *conn, acc, name, team string, age, idle, rot float64) *cred {
		x := w.k(c, "", "arn:aws:secretsmanager:"+c.place+":"+acc+":secret:"+name, name, "aws_secretsmanager_secret", "aws_secrets_manager", age, idle, rot)
		x.OwnerTeam = team
		return x
	}
	sec(c, prod, "payments/stripe-key", "Payments", 520, 0, 34)
	sec(c, prod, "payments/orders-db", "Payments", 520, 0, 61)
	sec(c, prod, "checkout/session-signing", "Storefront", 480, 0, 402)
	sec(c, prod, "marketing/mailing-list", "Marketing", 700, 191, 0)
	sec(c, prod, "platform/pagerduty", "Platform", 610, 0, 118)
	cert := w.k(c, "", "arn:aws:acm:eu-west-1:"+prod+":certificate/shop", "*.aster.example", "aws_acm_certificate", "aws_acm", 300, 0, 0)
	cert.Expires, cert.OwnerTeam, cert.LongLived, cert.Facts = w.in(280), "Platform", false, ingest.Facts{"auto_renew": true}
	cert = w.k(c, "", "arn:aws:iam::"+prod+":server-certificate/partner-gateway", "partner-gateway.aster.example", "aws_iam_server_certificate", "aws_iam", 345, 0, 0)
	cert.Expires, cert.OwnerTeam, cert.LongLived = w.in(108), "Logistics", false
	ssm := w.k(c, "", "arn:aws:ssm:eu-west-1:"+prod+":parameter/legacy/smtp-password", "/legacy/smtp-password", "aws_ssm_securestring", "aws_ssm", 1300, 260, 0)
	ssm.Plaintext, ssm.Path = true, "SSM parameter of type String"
	oidc := w.k(c, "", "arn:aws:iam::"+prod+":oidc-provider/token.actions.githubusercontent.com", "GitHub Actions", "aws_oidc_provider", "aws_iam", 420, 0, 0)
	oidc.LongLived, oidc.OwnerTeam = false, "Platform"

	bucket := func(c *conn, name, sens, team string, public bool) {
		c.res[name] = ingest.Resource{Native: s3(name), Name: name, Type: "aws_s3_bucket", Sensitivity: sens, OwnerTeam: team, Public: public, Region: c.place}
	}
	bucket(c, "aster-assets", "public", "Storefront", true)
	bucket(c, "aster-order-documents", "confidential", "Logistics", false)
	bucket(c, "aster-backups", "restricted", "Platform", false)
	bucket(c, "aster-loyalty-export", "confidential", "Marketing", false)
	bucket(c, "aster-partner-feed", "internal", "Logistics", false)
	bucket(c, "aster-releases", "internal", "Platform", false)
	for _, t := range [][3]string{{"payments", "restricted", "Payments"}, {"orders", "confidential", "Logistics"}, {"customers", "restricted", "Storefront"}, {"carts", "internal", "Storefront"}, {"sessions", "internal", "Platform"}} {
		c.res[t[0]] = ingest.Resource{Native: tbl(t[0]), Name: t[0], Type: "aws_dynamodb_table", Sensitivity: t[1], OwnerTeam: t[2], Region: c.place}
	}
	c.res["orders-db"] = ingest.Resource{Native: "arn:aws:rds:eu-west-1:" + prod + ":db:orders-db", Name: "orders-db", Type: "aws_rds_instance", Sensitivity: "restricted", OwnerTeam: "Logistics", Region: c.place}

	role(d, data, "warehouse-loader", "Data", 460, 0).does(40, "10.40.2", "DE", false, "aws-sdk-java/2.29", []string{s3("aster-lake-raw"), s3("aster-lake-curated")}, "s3:GetObject", "s3:PutObject", "glue:GetTable")
	w.can(d, arn(data, "role", "warehouse-loader"), "aws_inline_policy", "lake", 0.1, l("s3:GetObject s3:PutObject glue:GetTable"), []string{s3("aster-lake-raw/*"), s3("aster-lake-curated/*"), "arn:aws:glue:eu-central-1:" + data + ":table/*"})
	role(d, data, "ml-training", "Data", 350, 0).does(22, "10.40.8", "DE", true, "Boto3/1.35", []string{s3("aster-lake-curated"), s3("aster-models")}, "s3:GetObject", "s3:ListBucket", "sagemaker:CreateTrainingJob")
	w.can(d, arn(data, "role", "ml-training"), "aws_managed_policy", "AmazonSageMakerFullAccess", 0.3, l("sagemaker:*"), l("*"))
	w.can(d, arn(data, "role", "ml-training"), "aws_inline_policy", "read-lake", 0.3, l("s3:GetObject s3:ListBucket"), []string{s3("aster-lake-curated/*"), s3("aster-models/*")})
	role(d, data, "bi-dashboards", "Finance", 410, 0).does(17, "10.40.3", "DE", true, "athena-jdbc", []string{s3("aster-lake-curated")}, "athena:StartQueryExecution", "s3:GetObject")
	w.can(d, arn(data, "role", "bi-dashboards"), "aws_inline_policy", "query", 0.2, l("athena:StartQueryExecution s3:GetObject"), []string{"arn:aws:athena:eu-central-1:" + data + ":workgroup/bi", s3("aster-lake-curated/*")})
	role(d, data, "data-breakglass", "Security", 800, 300)
	w.can(d, arn(data, "role", "data-breakglass"), "aws_managed_policy", "AdministratorAccess", 300, l("*"), l("*"))
	user(d, data, "svc-tableau", "Finance", 620, 0).does(11, "10.40.3", "DE", true, "tableau/2025.3", []string{s3("aster-lake-curated")}, "athena:StartQueryExecution", "s3:GetObject")
	w.can(d, arn(data, "user", "svc-tableau"), "aws_inline_policy", "query", 0.3, l("athena:StartQueryExecution s3:GetObject"), []string{s3("aster-lake-curated/*")})
	w.k(d, arn(data, "user", "svc-tableau"), "AKIAEXAMPLETABLEAU01", "AKIAEXAMPLETABLEAU01", "aws_access_key", "aws_iam", 620, 0, 0)
	app(d, data, "function:", "lake-ingest", "aws_lambda", "Data", 400, "warehouse-loader", ingest.Facts{"runtime": "java21"})
	app(d, data, "function:", "lake-compact", "aws_lambda", "Data", 260, "warehouse-loader", ingest.Facts{"runtime": "java21"})
	app(d, data, "instance/", "i-0be7710fd2c4a9966", "aws_ec2_instance", "Data", 350, "ml-training", ingest.Facts{"imds_v2_required": true, "instance_id": "i-0be7710fd2c4a9966"}).Name = "training-node"
	sec(d, data, "warehouse/snowflake", "Data", 430, 0, 77)
	sec(d, data, "bi/tableau-login", "Finance", 600, 0, 0)
	bucket(d, "aster-lake-raw", "confidential", "Data", false)
	bucket(d, "aster-lake-curated", "confidential", "Data", false)
	bucket(d, "aster-models", "internal", "Data", false)
	bucket(d, "aster-open-data", "confidential", "Data", false)
}

// group puts people into a directory group, and gives the group a role.
func (c *conn) group(native, name, role string, eligible bool, members ...string) {
	g := &ingest.Group{Native: native, Name: name}
	for _, m := range members {
		if strings.Contains(m, "@") {
			m = fmt.Sprintf("%08x-user", num(c.key+m))
		}
		g.Members = append(g.Members, m)
	}
	c.groups[native] = g
	if role != "" {
		c.assign[role+native] = ingest.Assignment{Role: role, Group: native, Scope: c.scope, Eligible: eligible}
	}
}

func (w *world) humans(c *conn, typ string, only ...string) {
	for _, h := range people {
		if len(only) > 0 && !strings.Contains(strings.Join(only, " "), h.team) {
			continue
		}
		x := w.p(c, fmt.Sprintf("%08x-user", num(c.key+h.mail)), h.name, typ, h.team, 900, h.idle, ingest.Facts{"email": h.mail, "mfa": h.mfa, "title": h.team})
		x.Human, x.Method, x.Owner, x.Environment, x.Region = true, "directory_user", "", "", ""
		if h.idle < 90 {
			x.live = h.enabled && h.idle < 4
		}
	}
}

// teams makes one group for each team.
func (c *conn) teams() {
	per := map[string][]string{}
	for _, h := range people {
		if c.idents[fmt.Sprintf("%08x-user", num(c.key+h.mail))] != nil {
			per[h.team] = append(per[h.team], h.mail)
		}
	}
	for _, t := range sorted(per) {
		c.group(guid(c.key+"team"+t), "Team "+t, "", false, per[t]...)
	}
}
