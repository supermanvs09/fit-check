// Package catalog is the vocabulary of the product: which platforms there
// are, which of their objects count as non-human identities, and which checks
// apply to them. The database gets a copy, so that every reader sees the same.
package catalog

import (
	"slices"
	"strings"
)

// Platform describes one kind of system that can be connected.
type Platform struct {
	Key        string            `json:"key"`
	Name       string            `json:"name"`
	Short      string            `json:"short"`
	Group      string            `json:"group"` // cloud, directory, workload, delivery, data
	About      string            `json:"about"`
	ScopeType  string            `json:"scope_type"`
	ScopeLabel string            `json:"scope_label"`
	ScopeHint  string            `json:"scope_hint"`
	Endpoint   string            `json:"endpoint_hint"`
	Fixed      bool              `json:"endpoint_fixed"` // the address is the same for everybody
	Access     string            `json:"access"`         // what the read-only sign-in needs
	Reads      []string          `json:"reads"`
	Setup      []Step            `json:"setup"`
	Collect    bool              `json:"collects"` // this service can read the platform itself
	Types      map[string]string `json:"types"`    // platform value -> words
}

// Step is one instruction, with a command when there is one.
type Step struct {
	Title   string `json:"title"`
	Detail  string `json:"detail,omitempty"`
	Command string `json:"command,omitempty"`
}

// Platforms in the order they are shown.
var Platforms = []Platform{
	{Key: "aws", Name: "Amazon Web Services", Short: "AWS", Group: "cloud", ScopeType: "account", ScopeLabel: "Account ID", ScopeHint: "123456789012",
		Endpoint: "https://sts.amazonaws.com", Fixed: true, About: "IAM roles, users, workloads, access keys, secrets and certificates.",
		Access: "A role with the SecurityAudit and ViewOnlyAccess policies", Reads: []string{"IAM", "Lambda", "EC2", "ECS", "EKS", "Secrets Manager", "SSM", "ACM"},
		Setup: []Step{
			{Title: "Create a role for the reader", Detail: "Trust the account the reader runs in and set an external ID.", Command: "aws iam create-role --role-name nhi-reader --assume-role-policy-document file://trust.json"},
			{Title: "Attach the two read-only policies", Command: "aws iam attach-role-policy --role-name nhi-reader --policy-arn arn:aws:iam::aws:policy/SecurityAudit\naws iam attach-role-policy --role-name nhi-reader --policy-arn arn:aws:iam::aws:policy/job-function/ViewOnlyAccess"}},
		Types: map[string]string{"aws_iam_role": "IAM role", "aws_iam_user": "IAM user", "aws_ec2_instance": "EC2 instance", "aws_ecs_task": "ECS task", "aws_lambda": "Lambda function",
			"aws_eks_pod": "EKS pod", "aws_codebuild_project": "CodeBuild project", "aws_access_key": "Access key", "aws_sts_session": "STS session", "aws_oidc_provider": "OIDC provider",
			"aws_saml_provider": "SAML provider", "aws_secretsmanager_secret": "Secrets Manager secret", "aws_ssm_securestring": "SSM secure string", "aws_acm_certificate": "ACM certificate",
			"aws_iam_server_certificate": "IAM server certificate", "aws_rolesanywhere_cert": "Roles Anywhere certificate", "aws_workload_role": "Workload role", "aws_trust": "Trust policy",
			"aws_instance_profile": "Instance profile", "aws_managed_policy": "Managed policy", "aws_inline_policy": "Inline policy", "aws_group_policy": "Group policy",
			"aws_permission_boundary": "Permission boundary", "aws_scp": "Service control policy", "aws_s3_bucket": "S3 bucket", "aws_rds_instance": "RDS database", "aws_dynamodb_table": "DynamoDB table",
			"aws_kms_key": "KMS key", "aws_sqs_queue": "SQS queue", "aws_ecr_repository": "ECR repository"}},
	{Key: "entra", Name: "Microsoft Entra ID", Short: "Entra", Group: "directory", ScopeType: "entra_tenant", ScopeLabel: "Tenant ID", ScopeHint: "7b1f0c52-3f0e-4a57-9d3e-0c9f3f7d2a11",
		Endpoint: "https://graph.microsoft.com/v1.0", Fixed: true, About: "Service principals, managed identities, app registrations and their secrets.",
		Access: "An app registration with Application.Read.All and Directory.Read.All", Reads: []string{"Applications", "Service principals", "Directory roles", "App role assignments", "Groups"},
		Setup: []Step{
			{Title: "Register an application", Detail: "Entra admin centre, App registrations, New registration. Name it nhi-reader."},
			{Title: "Give it read permissions", Detail: "API permissions, Microsoft Graph, Application permissions: Application.Read.All, Directory.Read.All, RoleManagement.Read.Directory, AuditLog.Read.All. Then grant admin consent."},
			{Title: "Add a client secret", Detail: "Certificates & secrets, New client secret. Store it in your secret store as client_id:client_secret."}},
		Types: map[string]string{"entra_service_principal": "Service principal", "entra_user": "Entra user", "entra_managed_identity": "Managed identity", "entra_app_registration": "App registration", "entra_app_role": "App role",
			"entra_directory_role": "Directory role", "azure_rbac_role": "Azure role", "graph_permission": "Graph permission", "entra_client_secret": "Client secret", "entra_certificate": "Certificate",
			"entra_federated_credential": "Federated credential", "keyvault_secret": "Key Vault secret", "keyvault_certificate": "Key Vault certificate", "entra_federated_identity": "Federated identity",
			"entra_managed_identity_attach": "Managed identity use", "entra_app_permission": "App permission", "azure_key_vault": "Key vault", "azure_storage_account": "Storage account", "azure_sql_database": "SQL database", "azure_subscription": "Subscription"}},
	{Key: "okta", Name: "Okta", Short: "Okta", Group: "directory", ScopeType: "okta_org", ScopeLabel: "Org address", ScopeHint: "acme.okta.com",
		Endpoint: "https://acme.okta.com", About: "Service apps, API service integrations, service users and API tokens.",
		Access: "An API token of a read-only administrator", Reads: []string{"Apps", "API tokens", "Admin roles", "Groups", "Scopes"},
		Setup: []Step{
			{Title: "Create a read-only administrator", Detail: "Security, Administrators, Add administrator. Choose Read-only administrator."},
			{Title: "Create an API token as that person", Detail: "Security, API, Tokens, Create token. Limit it to the network of the reader."}},
		Types: map[string]string{"okta_service_app": "Service app", "okta_api_service_integration": "API service integration", "okta_service_user": "Service user", "okta_user": "Okta user", "okta_admin_role": "Admin role",
			"okta_custom_role": "Custom role", "okta_oauth_scope_grant": "Scope grant", "okta_api_token": "API token", "okta_client_secret": "Client secret", "okta_private_key_jwk": "Private key",
			"okta_app_assignment": "App assignment", "okta_scope": "Okta scope", "okta_group": "Okta group", "okta_app": "Okta app"}},
	{Key: "ping", Name: "PingOne", Short: "Ping", Group: "directory", ScopeType: "ping_environment", ScopeLabel: "Environment ID", ScopeHint: "b4d2a7c1-55f3-4f0a-8a77-6f0d5b1f9e23",
		Endpoint: "https://api.pingone.com/v1", About: "Worker apps, OAuth clients, service users and their secrets.",
		Access: "A worker app with the Environment Admin Read Only role", Reads: []string{"Applications", "Roles", "Users", "Certificates"},
		Setup: []Step{
			{Title: "Create a worker application", Detail: "Applications, Add application, Worker. Enable it."},
			{Title: "Give it a read-only role", Detail: "Roles, Grant roles: Identity Data Read Only and Environment Admin Read Only for this environment."},
			{Title: "Store its sign-in", Detail: "Store client_id:client_secret in your secret store."}},
		Types: map[string]string{"ping_worker_app": "Worker app", "ping_oauth_client": "OAuth client", "ping_service_user": "Service user", "ping_admin_role": "Admin role", "ping_custom_role": "Custom role",
			"ping_scope_grant": "Scope grant", "ping_client_secret": "Client secret", "ping_signing_certificate": "Signing certificate", "ping_api_token": "API token", "ping_app_assignment": "App assignment", "ping_scope": "Ping scope", "ping_environment": "Environment", "ping_population": "Population"}},
	{Key: "kubernetes", Name: "Kubernetes", Short: "Kubernetes", Group: "workload", ScopeType: "cluster", ScopeLabel: "Cluster name", ScopeHint: "prod-eks-1",
		Endpoint: "https://10.0.0.1:6443", About: "Service accounts, workloads, roles, bindings and secrets of a cluster.", Collect: true,
		Access: "A service account that may list accounts, roles, bindings, pods and secret names", Reads: []string{"Service accounts", "Deployments", "Roles", "Role bindings", "Secrets (names only)", "Namespaces"},
		Setup: []Step{
			{Title: "Create the reader and what it may see", Command: "kubectl create serviceaccount nhi-reader -n kube-system\nkubectl create clusterrole nhi-reader --verb=get,list --resource=serviceaccounts,namespaces,secrets,pods,deployments.apps,statefulsets.apps,daemonsets.apps,cronjobs.batch,roles.rbac.authorization.k8s.io,clusterroles.rbac.authorization.k8s.io,rolebindings.rbac.authorization.k8s.io,clusterrolebindings.rbac.authorization.k8s.io\nkubectl create clusterrolebinding nhi-reader --clusterrole=nhi-reader --serviceaccount=kube-system:nhi-reader"},
			{Title: "Make a token for it", Detail: "The reader never stores secret values, only their names and ages.", Command: "kubectl create token nhi-reader -n kube-system --duration=8760h"}},
		Types: map[string]string{"k8s_service_account": "Service account", "k8s_workload": "Workload", "k8s_role": "Role", "k8s_clusterrole": "Cluster role", "k8s_sa_token_secret": "Service account token",
			"k8s_secret": "Secret", "k8s_client_cert": "Client certificate", "k8s_pod_sa_mount": "Mounted account", "k8s_irsa": "IRSA", "k8s_workload_identity": "Workload identity", "k8s_rbac_rule": "RBAC rule", "k8s_namespace": "Namespace"}},
	{Key: "kong", Name: "Kong Gateway", Short: "Kong", Group: "workload", ScopeType: "workspace", ScopeLabel: "Workspace", ScopeHint: "default",
		Endpoint: "https://kong-admin.internal:8444", About: "Consumers, services, access groups and gateway credentials.", Collect: true,
		Access: "A read-only Admin API token", Reads: []string{"Consumers", "Services", "Routes", "ACLs", "Plugins", "Credentials (IDs only)"},
		Setup: []Step{
			{Title: "Create a read-only admin", Detail: "In Kong Enterprise: Teams, Admins, Invite admin, role super-admin-read-only. In Kong Gateway OSS the Admin API has no users: let only the reader's address reach it."}},
		Types: map[string]string{"kong_consumer": "Consumer", "kong_service": "Service", "kong_acl_group": "ACL group", "kong_rbac_role": "RBAC role", "kong_key_auth": "API key", "kong_jwt": "JWT credential",
			"kong_oauth2": "OAuth2 client", "kong_basic_auth": "Basic auth", "kong_mtls_cert": "Client certificate", "kong_route_acl": "Route ACL", "kong_plugin_bind": "Plugin", "kong_plugin_acl": "ACL plugin", "kong_route": "Route"}},
	{Key: "jenkins", Name: "Jenkins", Short: "Jenkins", Group: "delivery", ScopeType: "controller", ScopeLabel: "Controller name", ScopeHint: "jenkins-main",
		Endpoint: "https://jenkins.internal", About: "Service users, pipelines, API tokens and stored credentials.", Collect: true,
		Access: "A user with Overall/Read, Job/Read and Credentials/View", Reads: []string{"Users", "Jobs", "Credentials (IDs only)"},
		Setup: []Step{
			{Title: "Create a user for the reader", Detail: "Manage Jenkins, Users. Give it Overall/Read, Job/Read and Credentials/View."},
			{Title: "Create an API token as that user", Detail: "User, Security, API token. Store it as user:token in your secret store."}},
		Types: map[string]string{"jenkins_user": "User", "jenkins_pipeline": "Pipeline", "jenkins_api_token": "API token", "jenkins_credential": "Stored credential", "jenkins_role": "Role", "jenkins_job_credential": "Credential use", "jenkins_permission": "Permission", "jenkins_folder": "Folder"}},
	{Key: "vault", Name: "HashiCorp Vault", Short: "Vault", Group: "delivery", ScopeType: "cluster", ScopeLabel: "Cluster name", ScopeHint: "vault-prod",
		Endpoint: "https://vault.internal:8200", About: "AppRoles, entities, tokens, policies and secret engines.", Collect: true,
		Access: "A token with a policy that may list auth methods, roles and policies", Reads: []string{"Auth methods", "AppRoles", "Entities", "Policies", "Secret engines"},
		Setup: []Step{
			{Title: "Write a policy for the reader", Command: "vault policy write nhi-reader - <<EOF\npath \"sys/auth\" { capabilities = [\"read\"] }\npath \"sys/mounts\" { capabilities = [\"read\"] }\npath \"sys/policies/acl/*\" { capabilities = [\"read\", \"list\"] }\npath \"auth/approle/role/*\" { capabilities = [\"read\", \"list\"] }\npath \"identity/entity/*\" { capabilities = [\"read\", \"list\"] }\npath \"auth/token/accessors\" { capabilities = [\"list\", \"sudo\"] }\npath \"auth/token/lookup-accessor\" { capabilities = [\"update\"] }\npath \"auth/approle/role/+/secret-id-accessor/lookup\" { capabilities = [\"update\"] }\nEOF"},
			{Title: "Make a token with it", Command: "vault token create -policy=nhi-reader -period=768h"}},
		Types: map[string]string{"vault_approle": "AppRole", "vault_entity": "Entity", "vault_policy": "Policy", "vault_token": "Token", "vault_secret_id": "Secret ID", "vault_static_secret": "Stored secret", "vault_pki_cert": "Issued certificate", "vault_auth": "Auth method", "vault_policy_rule": "Policy rule", "vault_mount": "Secret engine"}},
	{Key: "github", Name: "GitHub", Short: "GitHub", Group: "delivery", ScopeType: "organization", ScopeLabel: "Organization", ScopeHint: "acme",
		Endpoint: "https://api.github.com", About: "Apps, machine users, workflows, tokens and deploy keys.",
		Access: "A GitHub App with read access to administration, members and actions", Reads: []string{"Installed apps", "Personal access tokens", "Deploy keys", "Workflows"},
		Setup: []Step{
			{Title: "Create a GitHub App for the organization", Detail: "Settings, Developer settings, GitHub Apps. Read-only: Administration, Members, Actions, Contents."},
			{Title: "Install it and store its token", Detail: "Install it on every repository and keep the token in your secret store."}},
		Types: map[string]string{"github_app": "GitHub App", "github_machine_user": "Machine user", "github_workflow": "Workflow", "github_pat_classic": "Classic token", "github_pat": "Fine-grained token", "github_app_key": "App private key", "github_deploy_key": "Deploy key", "github_oidc": "Workflow identity", "github_role": "Role", "github_permission": "Permission", "github_repository": "Repository"}},
	{Key: "kafka", Name: "Apache Kafka", Short: "Kafka", Group: "data", ScopeType: "cluster", ScopeLabel: "Cluster ID", ScopeHint: "kafka-prod",
		Endpoint: "kafka-1.internal:9093", About: "Principals, access lists, SCRAM users and client certificates.",
		Access: "A principal with Describe on the cluster", Reads: []string{"ACLs", "SCRAM users", "Topics", "Consumer groups"},
		Setup: []Step{
			{Title: "Let the reader describe the cluster", Command: "kafka-acls.sh --bootstrap-server kafka-1:9093 --command-config admin.properties --add --allow-principal User:nhi-reader --operation Describe --operation DescribeConfigs --cluster"}},
		Types: map[string]string{"kafka_principal": "Principal", "kafka_scram": "SCRAM password", "kafka_client_cert": "Client certificate", "kafka_acl": "ACL", "kafka_role": "Role", "kafka_topic": "Topic", "kafka_client": "Client"}},
	{Key: "postgres", Name: "PostgreSQL", Short: "PostgreSQL", Group: "data", ScopeType: "server", ScopeLabel: "Server name", ScopeHint: "orders-db",
		Endpoint: "postgres://db.internal:5432/postgres", About: "Login roles, memberships, grants and password settings.", Collect: true,
		Access: "A login role that is a member of pg_monitor", Reads: []string{"Roles", "Memberships", "Grants", "Databases"},
		Setup: []Step{
			{Title: "Create a login role for the reader", Command: "CREATE ROLE nhi_reader LOGIN PASSWORD 'choose-one' CONNECTION LIMIT 3;\nGRANT pg_monitor TO nhi_reader;", Detail: "Store it as user:password."}},
		Types: map[string]string{"pg_role": "Login role", "pg_group_role": "Group role", "pg_password": "Password", "pg_grant": "Grant", "pg_database": "Database", "pg_schema": "Schema", "pg_client": "Client"}},
	{Key: "rabbitmq", Name: "RabbitMQ", Short: "RabbitMQ", Group: "data", ScopeType: "cluster", ScopeLabel: "Cluster name", ScopeHint: "rabbit@mq-1",
		Endpoint: "https://rabbitmq.internal:15671", About: "Users, tags, permissions and virtual hosts.", Collect: true,
		Access: "A user with the administrator tag: RabbitMQ shows its users to nobody else", Reads: []string{"Users", "Permissions", "Virtual hosts", "Queues"},
		Setup: []Step{
			{Title: "Create a user for the reader", Detail: "Give it no permissions on any virtual host: it can then list users, but not read a message. Store it as user:password.", Command: "rabbitmqctl add_user nhi_reader 'choose-one'\nrabbitmqctl set_user_tags nhi_reader administrator"}},
		Types: map[string]string{"rmq_user": "User", "rmq_password": "Password", "rmq_tag": "Tag", "rmq_permission": "Permission", "rmq_vhost": "Virtual host", "rmq_client": "Client"}},
}

// ByKey finds a platform.
func ByKey(key string) *Platform {
	for i := range CodeHosts {
		if CodeHosts[i].Key == key {
			return &CodeHosts[i]
		}
	}
	for i := range Platforms {
		if Platforms[i].Key == key {
			return &Platforms[i]
		}
	}
	return nil
}

// CodeHosts are connected and read by the company's secret scanner alone. They
// have no identities here, only the secrets that were found in their code.
var CodeHosts = []Platform{
	{Key: "codecommit", Name: "AWS CodeCommit", Short: "CodeCommit", Group: "delivery", ScopeType: "account", ScopeLabel: "Account ID", About: "Repositories your secret scanner reads.", Reads: []string{"Code"}, Setup: []Step{}, Types: map[string]string{}},
	{Key: "bitbucket", Name: "Bitbucket", Short: "Bitbucket", Group: "delivery", ScopeType: "server", ScopeLabel: "Address", About: "Repositories your secret scanner reads.", Reads: []string{"Code"}, Setup: []Step{}, Types: map[string]string{}},
}

// OnlyCode says that a platform is one of these.
func OnlyCode(key string) bool {
	return slices.ContainsFunc(CodeHosts, func(p Platform) bool { return p.Key == key })
}

// SubjectType says which rows of a platform are one kind of identity.
type SubjectType struct {
	Platform, Type, Name, Table string
	NHI                         bool
	Values                      []string // principal_type, role_type or credential_type
	Order                       int
}

func st(p, t, name, table string, nhi bool, order int, values ...string) SubjectType {
	return SubjectType{p, t, name, table, nhi, values, order}
}

// SubjectTypes is the list behind ispm_subject_types.
var SubjectTypes = func() []SubjectType {
	out := []SubjectType{
		st("aws", "role", "IAM roles", "principal", true, 1, "aws_iam_role"),
		st("aws", "service_account", "Service accounts", "principal", true, 1, "aws_iam_user"),
		st("aws", "application", "Workloads", "principal", true, 2, "aws_ec2_instance", "aws_ecs_task", "aws_lambda", "aws_eks_pod", "aws_codebuild_project"),
		st("aws", "access_key", "Access keys", "credential", true, 3, "aws_access_key"),
		st("aws", "token", "Tokens and federation", "credential", true, 3, "aws_sts_session", "aws_oidc_provider", "aws_saml_provider"),
		st("aws", "secret", "Secrets", "credential", true, 3, "aws_secretsmanager_secret", "aws_ssm_securestring"),
		st("aws", "certificate", "Certificates", "credential", true, 3, "aws_acm_certificate", "aws_iam_server_certificate", "aws_rolesanywhere_cert"),

		st("entra", "service_principal", "Service principals", "principal", true, 1, "entra_service_principal", "service_principal"),
		st("entra", "managed_identity", "Managed identities", "principal", true, 1, "entra_managed_identity", "managed_identity"),
		st("entra", "application", "App registrations", "principal", true, 2, "entra_app_registration", "app_registration"),
		st("entra", "secret", "Secrets", "credential", true, 3, "entra_client_secret", "keyvault_secret"),
		st("entra", "certificate", "Certificates", "credential", true, 3, "entra_certificate", "keyvault_certificate"),
		st("entra", "token", "Federated credentials", "credential", true, 3, "entra_federated_credential"),

		st("entra", "person", "People", "principal", false, 6, "entra_user", "user"),
		st("okta", "person", "People", "principal", false, 6, "okta_user"),
		st("okta", "application", "Service apps", "principal", true, 2, "okta_service_app", "okta_api_service_integration"),
		st("okta", "service_account", "Service users", "principal", true, 1, "okta_service_user"),
		st("okta", "token", "API tokens", "credential", true, 3, "okta_api_token"),
		st("okta", "secret", "Client secrets", "credential", true, 3, "okta_client_secret"),
		st("okta", "access_key", "Private keys", "credential", true, 3, "okta_private_key_jwk"),

		st("ping", "application", "Worker and OAuth apps", "principal", true, 2, "ping_worker_app", "ping_oauth_client"),
		st("ping", "service_account", "Service users", "principal", true, 1, "ping_service_user"),
		st("ping", "secret", "Client secrets", "credential", true, 3, "ping_client_secret"),
		st("ping", "token", "API tokens", "credential", true, 3, "ping_api_token"),
		st("ping", "certificate", "Certificates", "credential", true, 3, "ping_signing_certificate"),

		st("kubernetes", "service_account", "Service accounts", "principal", true, 1, "k8s_service_account"),
		st("kubernetes", "application", "Workloads", "principal", true, 2, "k8s_workload"),
		st("kubernetes", "token", "Account tokens", "credential", true, 3, "k8s_sa_token_secret"),
		st("kubernetes", "secret", "Secrets", "credential", true, 3, "k8s_secret"),
		st("kubernetes", "certificate", "Client certificates", "credential", true, 3, "k8s_client_cert"),

		st("kong", "service_account", "Consumers", "principal", true, 1, "kong_consumer"),
		st("kong", "application", "Services", "principal", true, 2, "kong_service"),
		st("kong", "access_key", "API keys", "credential", true, 3, "kong_key_auth"),
		st("kong", "token", "JWT credentials", "credential", true, 3, "kong_jwt"),
		st("kong", "secret", "OAuth2 and basic auth", "credential", true, 3, "kong_oauth2", "kong_basic_auth"),
		st("kong", "certificate", "Client certificates", "credential", true, 3, "kong_mtls_cert"),

		st("jenkins", "service_account", "Service users", "principal", true, 1, "jenkins_user"),
		st("jenkins", "application", "Pipelines", "principal", true, 2, "jenkins_pipeline"),
		st("jenkins", "token", "API tokens", "credential", true, 3, "jenkins_api_token"),
		st("jenkins", "secret", "Stored credentials", "credential", true, 3, "jenkins_credential"),

		st("vault", "service_account", "Entities", "principal", true, 1, "vault_entity"),
		st("vault", "application", "AppRoles", "principal", true, 2, "vault_approle"),
		st("vault", "token", "Tokens", "credential", true, 3, "vault_token"),
		st("vault", "secret", "Secrets", "credential", true, 3, "vault_secret_id", "vault_static_secret"),
		st("vault", "certificate", "Issued certificates", "credential", true, 3, "vault_pki_cert"),

		st("github", "application", "Apps and workflows", "principal", true, 2, "github_app", "github_workflow"),
		st("github", "service_account", "Machine users", "principal", true, 1, "github_machine_user"),
		st("github", "token", "Access tokens", "credential", true, 3, "github_pat_classic", "github_pat"),
		st("github", "access_key", "Deploy and app keys", "credential", true, 3, "github_deploy_key", "github_app_key"),

		st("kafka", "service_account", "Principals", "principal", true, 1, "kafka_principal"),
		st("kafka", "secret", "SCRAM passwords", "credential", true, 3, "kafka_scram"),
		st("kafka", "certificate", "Client certificates", "credential", true, 3, "kafka_client_cert"),

		st("postgres", "service_account", "Login roles", "principal", true, 1, "pg_role"),
		st("postgres", "secret", "Passwords", "credential", true, 3, "pg_password"),

		st("rabbitmq", "service_account", "Users", "principal", true, 1, "rmq_user"),
		st("rabbitmq", "secret", "Passwords", "credential", true, 3, "rmq_password"),
	}
	for _, p := range Platforms {
		if p.Key != "aws" { // outside AWS a role is not an actor: checked, not scored
			out = append(out, st(p.Key, "access_role", "Roles", "access_role", false, 1))
		}
		out = append(out, st(p.Key, "resource", "Resources", "resource", false, 4))
	}
	return out
}()

// Own is this service's name for a type that the NHI monitor wrote. It leaves
// out the platform: service_principal instead of entra_service_principal.
func Own(platform, native string) string {
	if platform == "entra" && !strings.HasPrefix(native, "entra_") && !strings.HasPrefix(native, "keyvault_") && TypeOf(platform, native) != "" {
		return "entra_" + native
	}
	return native
}

// TypeOf finds the subject type of a platform's own type.
func TypeOf(platform, native string) string {
	for _, t := range SubjectTypes {
		if t.Platform != platform {
			continue
		}
		for _, v := range t.Values {
			if v == native {
				return t.Type
			}
		}
	}
	return ""
}

// TypeName is a subject type in words, one and many.
var TypeName = map[string][2]string{
	"role": {"Role", "Roles"}, "service_account": {"Service account", "Service accounts"}, "service_principal": {"Service principal", "Service principals"},
	"managed_identity": {"Managed identity", "Managed identities"}, "application": {"Application", "Applications"}, "access_key": {"Key", "Keys"}, "token": {"Token", "Tokens"},
	"secret": {"Secret", "Secrets"}, "certificate": {"Certificate", "Certificates"}, "access_role": {"Role", "Roles"}, "resource": {"Resource", "Resources"}, "person": {"Person", "People"},
}
