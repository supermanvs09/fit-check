package demo

import (
	"fmt"

	"github.com/deepalgorithms/nhi/internal/ingest"
)

func guid(s string) string {
	return fmt.Sprintf("%08x-%04x-4%03x-9%03x-%012x", num(s), num(s+"a")%0xffff, num(s+"b")%0xfff, num(s+"c")%0xfff, uint64(num(s+"d"))*77)
}

func (w *world) directories() {
	const tenant = "7b1f0c52-3f0e-4a57-9d3e-0c9f3f7d2a11"
	c := w.add("entra", "entra", "entra_tenant", tenant, "Aster Entra ID", "production", "", "https://graph.microsoft.com/v1.0", "env:NHI_READER_ASTER__ENTRA_READER")
	w.humans(c, "entra_user")
	c.role("62e90394", "Global Administrator", "entra_directory_role", true)
	c.role("9b895d92", "Application Administrator", "entra_directory_role", false)
	c.role("88d8e3e3", "Directory Readers", "entra_directory_role", false)
	c.teams()
	c.group("gr-cloud-admins", "Cloud administrators", "62e90394", false, "luca.bianchi@aster.example", "viktor.novak@aster.example")
	c.group("gr-app-owners", "Application owners", "9b895d92", true, "tomas.reyes@aster.example", "ines.duarte@aster.example", "hana.suzuki@aster.example")
	c.role("kv-user", "Key Vault Secrets User", "azure_rbac_role", false)
	w.can(c, "kv-user", "entra_app_permission", "Key Vault Secrets User", 0.3, l("Microsoft.KeyVault/vaults/secrets/getSecret/action"), l("*"))
	w.can(c, "88d8e3e3", "entra_app_permission", "Directory Readers", 0.5, l("Directory.Read.All"), l("*"))
	w.can(c, "9b895d92", "entra_app_permission", "Application Administrator", 0.5, l("Application.ReadWrite.All"), l("*"))
	sp := func(name, team string, age, idle float64) string {
		n := guid("sp" + name)
		w.p(c, n, name, "entra_service_principal", team, age, idle, ingest.Facts{"app_id": guid("app" + name)})
		return n
	}
	reg := func(name, team, audience string, age float64) string {
		n := guid("app" + name)
		w.p(c, n, name, "entra_app_registration", team, age, 0, ingest.Facts{"sign_in_audience": audience})
		return n
	}
	hr := sp("hr-sync", "Finance", 520, 0)
	c.idents[hr].does(14, "20.50.18", "NL", true, "Microsoft Graph SDK", nil, "GET /users", "GET /groups", "PATCH /users")
	w.can(c, hr, "entra_app_permission", "Microsoft Graph", 0.4, l("User.ReadWrite.All Group.Read.All"), l("*"))
	pw := sp("terraform-azure", "Platform", 610, 0)
	c.idents[pw].does(10, "20.50.21", "NL", true, "Terraform/1.10", nil, "GET /applications", "PATCH /applications", "GET /servicePrincipals")
	c.give("62e90394", pw)
	mail := sp("newsletter-connector", "Marketing", 480, 133)
	w.can(c, mail, "entra_app_permission", "Microsoft Graph", 133, l("Mail.Send"), l("*"))
	sso := sp("okta-provisioning", "Security", 700, 0)
	c.idents[sso].does(20, "20.50.30", "NL", false, "Okta SCIM", nil, "GET /users", "POST /groups/members")
	w.can(c, sso, "entra_app_permission", "Microsoft Graph", 0.2, l("Directory.Read.All GroupMember.ReadWrite.All"), l("*"))
	portal := reg("customer-portal", "Storefront", "AzureADMultipleOrgs", 560)
	inv := reg("invoice-approval", "Finance", "AzureADMyOrg", 380)
	bot := reg("teams-alert-bot", "", "AzureADMyOrg", 290)
	mi := guid("mi-vault")
	w.p(c, mi, "mi-app-secrets", "entra_managed_identity", "Platform", 310, 0, nil).does(25, "20.50.40", "NL", false, "Azure SDK", []string{"kv-aster-prod"}, "SecretGet", "SecretList")
	c.give("kv-user", mi)
	w.app(c, mi, "entra_managed_identity_attach", "entra_app_registration", portal, inv, bot)
	dep := guid("mi-deploy")
	w.p(c, dep, "mi-github-deploy", "entra_managed_identity", "Platform", 200, 0, nil).does(7, "140.82.113", "US", true, "Azure CLI", nil, "Microsoft.Web/sites/write", "Microsoft.Web/sites/read")
	w.can(c, dep, "entra_app_permission", "Website Contributor", 0.5, l("Microsoft.Web/sites/*"), []string{"/subscriptions/aster/resourceGroups/web"})
	c.binds["fed"] = ingest.Binding{Principal: dep, Type: "entra_federated_identity", Issuer: "https://token.actions.githubusercontent.com", Subject: "repo:aster-retail/web:environment:production", Used: w.ago(0.5), Sessions: 420}
	secret := func(app, name string, age, idle float64, ends int) *cred {
		x := w.k(c, app, guid("sec"+name), name, "entra_client_secret", "azure_key_vault", age, idle, 0)
		x.Expires = w.in(ends)
		return x
	}
	secret(portal, "portal-2025", 300, 0, 430)
	secret(portal, "portal-2024", 640, 154, 90)
	secret(inv, "approval-flow", 41, 0, 324)
	secret(bot, "bot-secret", 281, 0, 107)
	secret(hr, "hr-sync-secret", 510, 0, 220)
	x := w.k(c, pw, guid("tfcert"), "terraform-azure-cert", "entra_certificate", "azure_key_vault", 130, 0, 0)
	x.Expires, x.LongLived = w.in(235), false
	x = w.k(c, "", "https://kv-aster-prod.vault.azure.net/secrets/crm-api-key", "crm-api-key", "keyvault_secret", "azure_key_vault", 420, 0, 210)
	x.OwnerTeam = "Marketing"
	c.res["kv"] = ingest.Resource{Native: "kv-aster-prod", Name: "kv-aster-prod", Type: "azure_key_vault", Sensitivity: "restricted", OwnerTeam: "Platform"}
	c.res["st"] = ingest.Resource{Native: "stasterreports", Name: "stasterreports", Type: "azure_storage_account", Sensitivity: "confidential", OwnerTeam: "Finance", Public: true}

	o := w.add("okta", "okta", "okta_org", "aster.okta.example", "Aster Okta", "production", "", "https://aster.okta.example", "env:NHI_READER_ASTER__OKTA_TOKEN")
	w.humans(o, "okta_user", "Platform Security Storefront Payments")
	o.role("SUPER_ADMIN", "Super administrator", "okta_admin_role", true)
	o.role("READ_ONLY_ADMIN", "Read-only administrator", "okta_admin_role", false)
	o.teams()
	o.group("00gsecurity", "Okta administrators", "SUPER_ADMIN", false, "elena.rossi@aster.example")
	o.group("00gaudit", "Auditors", "READ_ONLY_ADMIN", false, "aisha.khan@aster.example", "luca.bianchi@aster.example")
	w.can(o, "READ_ONLY_ADMIN", "okta_scope", "Read-only administrator", 0.5, l("okta.users.read okta.groups.read okta.logs.read"), l("*"))
	w.p(o, "0oa1siem", "siem-log-reader", "okta_api_service_integration", "Security", 400, 0, nil).does(48, "10.60.2", "IE", false, "Elastic-Agent", nil, "system.log.read")
	w.can(o, "0oa1siem", "okta_scope", "okta.logs.read", 0.1, l("okta.logs.read"), l("*"))
	w.p(o, "0oa2hr", "workday-sync", "okta_service_app", "Finance", 640, 0, nil).does(12, "10.60.4", "IE", true, "okta-sdk-java", nil, "user.lifecycle.create", "user.account.update_profile", "group.user_membership.add")
	w.can(o, "0oa2hr", "okta_scope", "okta.users.manage", 0.4, l("okta.users.manage okta.groups.manage"), l("*"))
	w.p(o, "0oa3old", "helpdesk-automation", "okta_service_app", "", 720, 112, nil)
	w.can(o, "0oa3old", "okta_scope", "okta.apps.manage", 112, l("okta.apps.manage okta.users.manage"), l("*"))
	w.p(o, "00u9svc", "svc-okta-terraform", "okta_service_user", "Platform", 500, 0, nil).does(6, "10.20.50", "IE", true, "Terraform/1.10", nil, "application.lifecycle.update", "policy.rule.update")
	o.give("SUPER_ADMIN", "00u9svc")
	t := w.k(o, "00u9svc", "00Tterraform", "terraform-token", "okta_api_token", "okta", 500, 0, 0)
	t.Facts = ingest.Facts{}
	t = w.k(o, "", "00Tnagios", "monitoring-script", "okta_api_token", "okta", 890, 0, 0)
	t.Facts, t.OwnerTeam = ingest.Facts{"person": "viktor.novak@aster.example"}, "Platform"
	w.k(o, "0oa2hr", "csworkday", "workday-sync secret", "okta_client_secret", "okta", 370, 0, 0)
	key := w.k(o, "0oa1siem", "kidsiem", "siem-key-2026", "okta_private_key_jwk", "okta", 62, 0, 0)
	key.LongLived = false

	const pingEnv = "b4d2a7c1-55f3-4f0a-8a77-6f0d5b1f9e23"
	p := w.add("ping", "ping", "ping_environment", pingEnv, "Customer sign-in", "production", "", "https://api.pingone.com/v1", "env:NHI_READER_ASTER__PING_READER")
	p.role("env-admin", "Environment Admin", "ping_admin_role", true)
	p.role("idr", "Identity Data Read Only", "ping_admin_role", false)
	w.can(p, "idr", "ping_scope", "Identity Data Read Only", 0.5, l("p1:read:user"), l("*"))
	w.p(p, guid("wk1"), "customer-export", "ping_worker_app", "Marketing", 310, 0, nil).does(10, "10.61.2", "IE", true, "PingOne SDK", nil, "USER.READ", "POPULATION.READ")
	p.give("env-admin", guid("wk1"))
	w.p(p, guid("wk2"), "shop-login", "ping_oauth_client", "Storefront", 540, 0, nil).does(64, "10.20.6", "IE", false, "oidc-client", nil, "AUTHENTICATION.TOKEN", "USER.SESSION")
	w.p(p, guid("wk3"), "mobile-login", "ping_oauth_client", "Storefront", 410, 0, nil).does(44, "10.20.6", "IE", false, "AppAuth", nil, "AUTHENTICATION.TOKEN", "USER.SESSION")
	w.p(p, guid("wk4"), "fraud-check", "ping_worker_app", "Payments", 190, 0, nil).does(31, "10.20.4", "IE", false, "PingOne SDK", nil, "RISK.EVALUATE")
	p.give("idr", guid("wk4"))
	w.k(p, guid("wk1"), "cs-export", "customer-export secret", "ping_client_secret", "pingone", 310, 0, 0)
	w.k(p, guid("wk2"), "cs-shop", "shop-login secret", "ping_client_secret", "pingone", 540, 0, 58)
	s := w.k(p, "", "sig-1", "token-signing-2026", "ping_signing_certificate", "pingone", 200, 0, 0)
	s.Expires, s.LongLived, s.OwnerTeam = w.in(165), false, "Security"
	p.res["pop"] = ingest.Resource{Native: "customers", Name: "Customers", Type: "ping_population", Sensitivity: "restricted", OwnerTeam: "Storefront"}
}

func (w *world) workloads() {
	c := w.add("k8s", "kubernetes", "cluster", "prod-eks-1", "prod-eks-1", "production", "eu-west-1", "https://k8s.aster.example:6443", "env:NHI_READER_ASTER__K8S_TOKEN")
	c.role("cluster-admin", "cluster-admin", "k8s_clusterrole", true)
	c.role("edit", "edit", "k8s_clusterrole", false)
	c.role("secret-reader", "secret-reader", "k8s_clusterrole", false)
	c.role("shop/app", "shop-app", "k8s_role", false)
	c.role("monitoring", "monitoring", "k8s_clusterrole", false)
	c.role("rollout", "argo-rollout", "k8s_clusterrole", false)
	w.can(c, "edit", "k8s_rbac_rule", "edit", 0, l("get:pods list:pods create:pods delete:pods get:secrets list:secrets update:deployments"), l("*"))
	w.can(c, "secret-reader", "k8s_rbac_rule", "secret-reader", 0, l("get:secrets list:secrets"), l("*"))
	w.can(c, "shop/app", "k8s_rbac_rule", "shop-app", 0, l("get:configmaps watch:configmaps"), l("namespaces/shop"))
	w.can(c, "monitoring", "k8s_rbac_rule", "monitoring", 0, l("get:pods list:pods get:nodes get:metrics"), l("*"))
	w.can(c, "rollout", "k8s_rbac_rule", "argo-rollout", 0, l("*:deployments create:rolebindings get:pods"), l("*"))
	sa := func(ns, name, team string, age float64, mount bool) string {
		n := "system:serviceaccount:" + ns + ":" + name
		x := w.p(c, n, name, "k8s_service_account", team, age, 0, ingest.Facts{"namespace": ns, "automount_token": mount})
		x.Path = ns + "/" + name
		return n
	}
	wl := func(ns, name, team string, account string) string {
		n := "apps/v1/deployments/" + ns + "/" + name
		x := w.p(c, n, name, "k8s_workload", team, 300, 0, ingest.Facts{"namespace": ns, "kind": "Deployment"})
		x.Path = ns + "/" + name
		w.app(c, account, "k8s_pod_sa_mount", "k8s_workload", n)
		return n
	}
	argo := sa("argocd", "argocd-controller", "Platform", 520, true)
	c.idents[argo].does(40, "10.30.1", "IE", false, "argocd/2.13", nil, "get:applications", "update:deployments", "create:pods")
	c.give("cluster-admin", argo)
	wl("argocd", "argocd-application-controller", "Platform", argo)
	shop := sa("shop", "shop-frontend", "Storefront", 410, true)
	c.idents[shop].does(18, "10.30.4", "IE", false, "client-go", nil, "get:configmaps", "watch:configmaps")
	c.give("shop/app", shop)
	wl("shop", "frontend", "Storefront", shop)
	cart := sa("shop", "cart", "Storefront", 410, true)
	wl("shop", "cart", "Storefront", cart)
	def := sa("batch", "default", "", 610, true)
	c.idents[def].does(9, "10.30.9", "IE", false, "kubectl", nil, "list:pods")
	for _, j := range []string{"price-import", "sitemap", "stock-sync"} {
		wl("batch", j, "Logistics", def)
	}
	mon := sa("monitoring", "prometheus", "Platform", 590, true)
	c.idents[mon].does(50, "10.30.2", "IE", false, "Prometheus/3.0", nil, "list:pods", "get:nodes", "get:metrics")
	c.give("monitoring", mon)
	wl("monitoring", "prometheus", "Platform", mon)
	ext := sa("external-secrets", "external-secrets", "Platform", 300, true)
	c.idents[ext].does(26, "10.30.3", "IE", false, "external-secrets/0.12", nil, "get:secrets", "update:secrets")
	c.give("secret-reader", ext)
	wl("external-secrets", "external-secrets", "Platform", ext)
	t := w.k(c, argo, "argocd/argocd-token-x7k2p", "argocd-token-x7k2p", "k8s_sa_token_secret", "k8s_etcd", 520, -1, 0)
	t.Facts = ingest.Facts{"namespace": "argocd"}
	for _, s := range [][3]string{{"shop", "stripe-webhook", "Storefront"}, {"shop", "session-key", "Storefront"}, {"batch", "ftp-login", ""}, {"monitoring", "grafana-admin", "Platform"}} {
		x := w.k(c, "", s[0]+"/"+s[1], s[1], "k8s_secret", "k8s_etcd", 250+float64(num(s[1])%200), -1, 0)
		x.Facts, x.OwnerTeam = ingest.Facts{"namespace": s[0]}, s[2]
	}
	crt := w.k(c, "", "ingress/shop-tls", "shop-tls", "k8s_client_cert", "k8s_etcd", 40, -1, 0)
	crt.Expires, crt.LongLived, crt.Facts, crt.OwnerTeam = w.in(140), false, ingest.Facts{"namespace": "ingress", "auto_renew": true}, "Platform"
	for _, n := range [][2]string{{"shop", "confidential"}, {"batch", "internal"}, {"argocd", "restricted"}, {"monitoring", "internal"}} {
		c.res[n[0]] = ingest.Resource{Native: "namespaces/" + n[0], Name: n[0], Type: "k8s_namespace", Sensitivity: n[1], OwnerTeam: map[string]string{"shop": "Storefront", "argocd": "Platform", "monitoring": "Platform"}[n[0]]}
	}

	g := w.add("kong", "kong", "workspace", "public-api", "Public API gateway", "production", "eu-west-1", "https://kong-admin.aster.example:8444", "env:NHI_READER_ASTER__KONG_TOKEN")
	svc := func(name, team string, age float64, auth ...any) string {
		if auth == nil {
			auth = []any{}
		}
		w.p(g, name, name, "kong_service", team, age, 0, ingest.Facts{"auth_plugins": auth}).does(0, "", "", false, "", nil)
		return name
	}
	con := func(name, team string, age float64, limited bool) string {
		w.p(g, "consumer/"+name, name, "kong_consumer", team, age, 0, ingest.Facts{"network_limited": limited}).does(30+num(name)%30, fmt.Sprintf("185.12.%d", num(name)%200), "DE", false, "okhttp/4.12", nil, "GET /orders", "POST /orders", "GET /products")
		return "consumer/" + name
	}
	svc("orders-api", "Logistics", 420, "jwt")
	svc("products-api", "Storefront", 420, "key-auth")
	svc("reviews-api", "Storefront", 260)
	m1 := con("marketplace-partner", "Logistics", 380, false)
	m2 := con("mobile-app", "Storefront", 420, false)
	m3 := con("price-comparison", "", 510, false)
	con("warehouse-scanner", "Logistics", 200, true)
	w.k(g, m1, "key-mkt-1", "marketplace key", "kong_key_auth", "kong_db", 380, -1, 0)
	w.k(g, m1, "key-mkt-2", "marketplace key (new)", "kong_key_auth", "kong_db", 95, -1, 0)
	w.k(g, m2, "jwt-mobile", "mobile app JWT", "kong_jwt", "kong_db", 420, -1, 45)
	w.k(g, m3, "key-price", "price comparison key", "kong_key_auth", "kong_db", 510, -1, 0)
	w.k(g, "consumer/warehouse-scanner", "ba-scan", "scanner login", "kong_basic_auth", "kong_db", 200, -1, 0)
	g.res["r1"] = ingest.Resource{Native: "/orders", Name: "/orders", Type: "kong_route", Sensitivity: "confidential", OwnerTeam: "Logistics"}
	g.res["r2"] = ingest.Resource{Native: "/reviews", Name: "/reviews", Type: "kong_route", Sensitivity: "public", Public: true, OwnerTeam: "Storefront"}
}

func (w *world) delivery() {
	c := w.add("jenkins", "jenkins", "controller", "jenkins.aster.example", "Build server", "production", "", "https://jenkins.aster.example", "env:NHI_READER_ASTER__JENKINS_TOKEN")
	c.role("admin", "Administrator", "jenkins_role", true)
	c.role("deployer", "Deployer", "jenkins_role", false)
	w.can(c, "deployer", "jenkins_permission", "Deployer", 0.4, l("Job/Build Job/Read Credentials/View"), l("*"))
	w.p(c, "user/release-bot", "release-bot", "jenkins_user", "Platform", 900, 0, nil).does(12, "10.20.50", "IE", true, "jenkins-cli", nil, "job.build", "job.read")
	c.give("deployer", "user/release-bot")
	w.p(c, "user/automation", "automation", "jenkins_user", "", 1300, 0, nil).does(5, "10.20.50", "IE", true, "python-jenkins", nil, "job.build", "job.configure")
	c.give("admin", "user/automation")
	for _, j := range [][2]string{{"web-release", "Storefront"}, {"payments-release", "Payments"}, {"infra-apply", "Platform"}, {"nightly-tests", ""}} {
		w.p(c, "job/"+j[0], j[0], "jenkins_pipeline", j[1], 600, 0, nil).does(4, "10.20.50", "IE", true, "Jenkins", nil, "build.start", "build.finish")
		w.app(c, "user/release-bot", "jenkins_job_credential", "jenkins_pipeline", "job/"+j[0])
	}
	w.k(c, "user/automation", "tok-automation", "automation token", "jenkins_api_token", "jenkins", 1300, 0, 0)
	w.k(c, "user/release-bot", "tok-release", "release token", "jenkins_api_token", "jenkins", 74, 0, 0)
	for _, s := range [][3]string{{"aws-deploy", "Platform", "0"}, {"npm-publish", "Storefront", "0"}, {"sonar-token", "Platform", "0"}, {"old-ftp", "", "310"}} {
		idle := 0.0
		if s[2] != "0" {
			idle = 310
		}
		w.k(c, "", "cred/"+s[0], s[0], "jenkins_credential", "jenkins", 700, idle, 0).OwnerTeam = s[1]
	}
	x := w.k(c, "", "job/nightly-tests/env", "TEST_DB_PASSWORD", "jenkins_credential", "job_configuration", 380, 0, 0)
	x.Plaintext, x.Path = true, "job/nightly-tests/config.xml"

	v := w.add("vault", "vault", "cluster", "vault-prod", "vault-prod", "production", "eu-west-1", "https://vault.aster.example:8200", "env:NHI_READER_ASTER__VAULT_TOKEN")
	pol := func(name string, actions, target string) {
		v.role(name, name, "vault_policy", name == "root")
		if actions != "" {
			w.can(v, name, "vault_policy_rule", name, -1, l(actions), l(target))
		}
	}
	pol("payments", "read:secret/data/payments", "secret/data/payments/*")
	pol("orders", "read:secret/data/orders", "secret/data/orders/*")
	pol("ops", "read:secret/data/* list:secret/metadata/* update:sys/policies/acl/*", "*")
	ar := func(name, team, policy string, limited bool, wl ...string) {
		n := "approle/" + name
		w.p(v, n, name, "vault_approle", team, 340, 0, ingest.Facts{"network_limited": limited}).does(20+num(name)%20, "10.20.4", "IE", false, "Vault API", []string{"secret/" + policy}, "read:secret", "update:auth/token/renew-self")
		v.give(policy, n)
		w.app(v, n, "vault_auth", "service", wl...)
		w.k(v, n, "sid-"+name, name+" secret ID", "vault_secret_id", "vault", 340, -1, float64(20+num(name)%160))
	}
	ar("payments-api", "Payments", "payments", true, "payments-api")
	ar("order-worker", "Logistics", "orders", true, "order-worker")
	ar("ops-automation", "Platform", "ops", false, "ansible", "backup-runner", "db-rotation", "cert-renewal")
	r := w.k(v, "", "acc-root-1", "root token", "vault_token", "vault", 640, -1, 0)
	r.Facts, r.OwnerTeam = ingest.Facts{"policies": []string{"root"}}, "Platform"
	w.k(v, "", "secret/orders/db", "orders/db", "vault_static_secret", "vault", 400, -1, 52).OwnerTeam = "Logistics"
	w.k(v, "", "secret/payments/psp", "payments/psp", "vault_static_secret", "vault", 400, -1, 33).OwnerTeam = "Payments"
	v.res["kv"] = ingest.Resource{Native: "secret/data/payments/*", Name: "secret/payments", Type: "vault_mount", Sensitivity: "restricted", OwnerTeam: "Payments"}
	v.res["kv2"] = ingest.Resource{Native: "secret/data/orders/*", Name: "secret/orders", Type: "vault_mount", Sensitivity: "restricted", OwnerTeam: "Logistics"}

	g := w.add("github", "github", "organization", "aster-retail", "aster-retail", "", "", "https://api.github.com", "env:NHI_READER_ASTER__GITHUB_APP")
	app := func(name, typ, team string, age, idle float64) string {
		w.p(g, typ+"/"+name, name, typ, team, age, idle, nil)
		return typ + "/" + name
	}
	ren := app("renovate", "github_app", "Platform", 520, 0)
	g.idents[ren].does(16, "52.7.12", "US", false, "Renovate", []string{"aster-retail/web"}, "pull_request.create", "git.push", "contents.read")
	w.can(g, ren, "github_permission", "Renovate", 0.2, l("contents:write pull_requests:write"), l("aster-retail/*"))
	cop := app("code-review-assistant", "github_app", "", 70, 0)
	g.idents[cop].does(11, "52.7.80", "US", true, "review-app/1.4", []string{"aster-retail/web"}, "contents.read", "pull_request.comment")
	w.can(g, cop, "github_permission", "code-review-assistant", 0.3, l("contents:read pull_requests:write administration:write"), l("aster-retail/*"))
	bot := app("aster-bot", "github_machine_user", "Platform", 1100, 0)
	g.idents[bot].does(20, "10.20.50", "IE", true, "git/2.47", []string{"aster-retail/infra"}, "git.push", "git.clone", "contents.read")
	w.can(g, bot, "github_permission", "Owner of 14 repositories", 0.3, l("contents:write"), l("aster-retail/*"))
	dw := app("web/deploy.yml", "github_workflow", "Storefront", 400, 0)
	g.idents[dw].does(6, "140.82.112", "US", true, "actions/runner", []string{"aster-retail/web"}, "workflow.run")
	app("old-reports/build.yml", "github_workflow", "", 900, 240)
	w.k(g, bot, "pat-bot-classic", "aster-bot classic token", "github_pat_classic", "github", 610, 0, 0)
	w.k(g, bot, "pat-bot-infra", "aster-bot infra token", "github_pat", "github", 80, 0, 0).Expires = w.in(285)
	pt := w.k(g, "", "pat-luca", "release notes script", "github_pat_classic", "github", 260, 0, 0)
	pt.Facts, pt.OwnerTeam = ingest.Facts{"person": "luca.bianchi@aster.example"}, "Platform"
	w.k(g, "", "dk-infra", "infra deploy key", "github_deploy_key", "github", 480, 0, 0).OwnerTeam = "Platform"
	w.k(g, "", "dk-old", "old-reports deploy key", "github_deploy_key", "github", 900, 240, 0)
	for _, n := range [][3]string{{"web", "internal", "Storefront"}, {"payments", "confidential", "Payments"}, {"infra", "confidential", "Platform"}, {"design-system", "public", "Storefront"}} {
		g.res[n[0]] = ingest.Resource{Native: "aster-retail/" + n[0], Name: n[0], Type: "github_repository", Sensitivity: n[1], OwnerTeam: n[2], Public: n[1] == "public"}
	}
}

func (w *world) stores() {
	c := w.add("kafka", "kafka", "cluster", "events-prod", "events-prod", "production", "eu-west-1", "kafka-1.aster.example:9093", "env:NHI_READER_ASTER__KAFKA_READER")
	kp := func(name, team string, age float64, limited bool, actions, target string, wl ...string) {
		n := "User:" + name
		w.p(c, n, name, "kafka_principal", team, age, 0, ingest.Facts{"network_limited": limited}).does(24+num(name)%20, "10.20.8", "IE", false, "librdkafka/2.6", []string{target}, "PRODUCE", "FETCH")
		w.can(c, n, "kafka_acl", "ACL for "+name, -1, l(actions), l(target))
		w.app(c, n, "kafka_client", "client", wl...)
		w.k(c, n, "scram-"+name, name+" password", "kafka_scram", "kafka", age, -1, float64(30+num(name)%300))
	}
	kp("orders-producer", "Logistics", 420, true, "topic:write topic:describe", "orders.*", "order-worker")
	kp("payments-consumer", "Payments", 420, true, "topic:read group:read", "payments.*", "payments-api")
	kp("analytics", "Data", 380, false, "topic:read group:read", "*", "lake-ingest", "clickstream")
	kp("connect", "", 600, false, "topic:* group:*", "*", "kafka-connect-1", "kafka-connect-2", "kafka-connect-3", "mirror-maker")
	c.role("super.users", "super.users", "kafka_role", true)
	kp("kafka-admin", "Platform", 720, true, "cluster:alter", "*")
	c.give("super.users", "User:kafka-admin")
	c.res["t1"] = ingest.Resource{Native: "payments.events", Name: "payments.events", Type: "kafka_topic", Sensitivity: "restricted", OwnerTeam: "Payments"}
	c.res["t2"] = ingest.Resource{Native: "orders.events", Name: "orders.events", Type: "kafka_topic", Sensitivity: "confidential", OwnerTeam: "Logistics"}
	c.res["t3"] = ingest.Resource{Native: "clickstream", Name: "clickstream", Type: "kafka_topic", Sensitivity: "internal", OwnerTeam: "Data"}

	p := w.add("postgres", "postgres", "server", "orders-db", "orders-db", "production", "eu-west-1", "postgres://orders-db.aster.example:5432/orders", "env:NHI_READER_ASTER__PG_READER")
	pg := func(name, team string, age float64, limited bool, hash string, ends int, actions, target string) {
		w.p(p, name, name, "pg_role", team, age, 0, ingest.Facts{"network_limited": limited}).does(30+num(name)%25, "10.20.4", "IE", false, "pgx", []string{"orders", "order_items"}, "SELECT", "INSERT", "UPDATE")
		if actions != "" {
			w.can(p, name, "pg_grant", "Grants of "+name, -1, l(actions), l(target))
		}
		k := w.k(p, name, "pw-"+name, name+" password", "pg_password", "pg_authid", age, -1, 0)
		k.Facts = ingest.Facts{"password_hash": hash}
		if ends > 0 {
			k.Expires = w.in(ends)
		}
	}
	pg("orders_app", "Logistics", 420, true, "scram-sha-256", 300, "SELECT INSERT UPDATE", "public.orders public.order_items")
	pg("payments_app", "Payments", 420, true, "scram-sha-256", 0, "SELECT INSERT UPDATE", "public.payments")
	pg("reporting", "Finance", 700, false, "md5", 0, "SELECT", "*")
	pg("etl_loader", "Data", 510, false, "scram-sha-256", 118, "ALL", "*")
	p.role("superuser", "SUPERUSER", "pg_group_role", true)
	pg("migrator", "Platform", 640, true, "scram-sha-256", 0, "", "")
	p.give("superuser", "migrator")
	p.res["d1"] = ingest.Resource{Native: "public.payments", Name: "public.payments", Type: "pg_schema", Sensitivity: "restricted", OwnerTeam: "Payments"}
	p.res["d2"] = ingest.Resource{Native: "public.orders", Name: "public.orders", Type: "pg_schema", Sensitivity: "confidential", OwnerTeam: "Logistics"}

	r := w.add("rabbit", "rabbitmq", "cluster", "rabbit@mq-1", "Task queue", "production", "eu-west-1", "https://rabbit.aster.example:15671", "env:NHI_READER_ASTER__RMQ_READER")
	r.role("administrator", "administrator", "rmq_tag", true)
	for _, u := range [][3]string{{"invoice-worker", "Finance", "invoices"}, {"mail-worker", "Marketing", "mail"}, {"thumbnailer", "Storefront", "images"}} {
		w.p(r, u[0], u[0], "rmq_user", u[1], 460, 0, ingest.Facts{"network_limited": true}).does(22, "10.20.33", "IE", false, "amqp091-go", []string{u[2]}, "queue.consume", "basic.publish")
		w.can(r, u[0], "rmq_permission", "Permissions on "+u[2], -1, l("read write"), l(u[2]+".*"))
		w.k(r, u[0], "pw-"+u[0], u[0]+" password", "rmq_password", "rabbitmq", 460, -1, float64(num(u[0])%200))
	}
	w.p(r, "guest", "guest", "rmq_user", "", 900, 0, ingest.Facts{"network_limited": false}).does(0, "", "", false, "", nil)
	r.give("administrator", "guest")
	w.k(r, "guest", "pw-guest", "guest password", "rmq_password", "rabbitmq", 900, -1, 0)
	r.res["v"] = ingest.Resource{Native: "invoices.*", Name: "invoices", Type: "rmq_vhost", Sensitivity: "confidential", OwnerTeam: "Finance"}
}
