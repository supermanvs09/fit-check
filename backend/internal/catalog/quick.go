package catalog

import "slices"

// Quick is one change this service can make on a platform by itself, after it
// was reviewed. What is not listed here is done by a person with the steps of
// the control: a fix that needs judgement is never offered as one click.
type Quick struct {
	Key      string   `json:"key"`
	Platform string   `json:"platform"`
	Name     string   `json:"name"`  // what it does, in a few words
	About    string   `json:"about"` // what changes
	Stops    string   `json:"stops"` // what may stop working
	Undo     string   `json:"undo"`  // how it is taken back; empty when it cannot be
	Risk     string   `json:"risk_level"`
	Needs    []string `json:"needs"` // what the access has to be allowed
	Kinds    []string `json:"-"`     // the controls it answers
	Types    []string `json:"-"`     // the types of object it works on
}

// Undoable says whether the state from before can be put back.
func (q *Quick) Undoable() bool { return q.Undo != "" }

// Quicks are all of them.
var Quicks = []Quick{
	{Key: "aws.deactivate_key", Platform: "aws", Name: "Switch the access key off", About: "The key becomes inactive. It stays in the account, so it can be switched on again.",
		Stops: "Whatever still signs in with this key is refused at once.", Undo: "The key is switched on again.", Risk: "low",
		Needs: []string{"iam:ListAccessKeys", "iam:UpdateAccessKey"}, Kinds: []string{"unused_credential", "leaked", "two_keys"}, Types: []string{"aws_access_key", "aws_iam_user"}},
	{Key: "aws.quarantine", Platform: "aws", Name: "Lock it with a policy that denies everything", About: "An inline policy named NHI-Quarantine denies every action. Its other policies stay as they are.",
		Stops: "Whatever still uses this identity is refused at once.", Undo: "The policy is taken away, and its rights are what they were.", Risk: "medium",
		Needs: []string{"iam:GetRolePolicy", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:GetUserPolicy", "iam:PutUserPolicy", "iam:DeleteUserPolicy"}, Kinds: []string{"inactive"}, Types: []string{"aws_iam_role", "aws_iam_user"}},
	{Key: "aws.deny_escalation", Platform: "aws", Name: "Deny the actions that give it more rights", About: "An inline policy named NHI-DenyEscalation denies the actions with which it can widen its own rights. Everything else it does goes on.",
		Stops: "Work in which this identity changes roles, policies or keys.", Undo: "The policy is taken away.", Risk: "medium",
		Needs: []string{"iam:GetRolePolicy", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:GetUserPolicy", "iam:PutUserPolicy", "iam:DeleteUserPolicy"}, Kinds: []string{"escalate"}, Types: []string{"aws_iam_role", "aws_iam_user"}},
	{Key: "aws.deny_pass_role", Platform: "aws", Name: "Deny handing on the stronger roles", About: "An inline policy named NHI-DenyPassRole denies handing the stronger roles to compute. It can still hand on all others.",
		Stops: "Deployments in which this identity starts something with one of these roles.", Undo: "The policy is taken away.", Risk: "medium",
		Needs: []string{"iam:GetRolePolicy", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:GetUserPolicy", "iam:PutUserPolicy", "iam:DeleteUserPolicy"}, Kinds: []string{"pass_role"}, Types: []string{"aws_iam_role", "aws_iam_user"}},
	{Key: "aws.block_public_bucket", Platform: "aws", Name: "Close the bucket to the internet", About: "Block Public Access is switched on for the bucket. Policies and lists that open it to everybody no longer count.",
		Stops: "Everybody who opens files of this bucket without signing in.", Undo: "The settings from before are put back.", Risk: "medium",
		Needs: []string{"s3:GetBucketPublicAccessBlock", "s3:PutBucketPublicAccessBlock"}, Kinds: []string{"public_sensitive"}, Types: []string{"aws_s3_bucket"}},
	{Key: "aws.require_imdsv2", Platform: "aws", Name: "Require session tokens for the metadata service", About: "The instance answers only to IMDSv2. It keeps running.",
		Stops: "Old software on the instance that reads its credentials the old way.", Undo: "The old way is allowed again.", Risk: "low",
		Needs: []string{"ec2:DescribeInstances", "ec2:ModifyInstanceMetadataOptions"}, Kinds: []string{"metadata_v1"}, Types: []string{"aws_ec2_instance"}},

	{Key: "entra.own_tenant_only", Platform: "entra", Name: "Accept sign-ins from your own company only", About: "The sign-in audience of the application becomes your own tenant.",
		Stops: "People of other companies who sign in to this application.", Undo: "The audience from before is put back.", Risk: "medium",
		Needs: []string{"Application.ReadWrite.All"}, Kinds: []string{"any_tenant"}, Types: []string{"entra_app_registration"}},
	{Key: "entra.remove_secret", Platform: "entra", Name: "Remove the client secret", About: "The secret is taken away from the application. Its other secrets stay.",
		Stops: "Whatever still signs in with this secret.", Risk: "medium",
		Needs: []string{"Application.ReadWrite.All"}, Kinds: []string{"expired", "unused_credential", "leaked"}, Types: []string{"entra_client_secret"}},
	{Key: "entra.disable_app", Platform: "entra", Name: "Switch its sign-in off", About: "The service principal can no longer sign in. Its rights stay for the day it is needed again.",
		Stops: "Whatever still signs in as this application.", Undo: "It may sign in again.", Risk: "medium",
		Needs: []string{"Application.ReadWrite.All"}, Kinds: []string{"inactive"}, Types: []string{"entra_service_principal"}},
	{Key: "entra.disable_user", Platform: "entra", Name: "Switch the account off", About: "The person can no longer sign in. The account and what belongs to it stay.",
		Stops: "This person signing in anywhere through Entra ID.", Undo: "The account is switched on again.", Risk: "medium",
		Needs: []string{"User.EnableDisableAccount.All", "User.Read.All"}, Kinds: []string{"person_inactive"}, Types: []string{"entra_user"}},

	{Key: "okta.suspend_user", Platform: "okta", Name: "Suspend the account", About: "Nobody can sign in with it any more. The account, its groups and its applications stay.",
		Stops: "Everybody and everything that signs in through Okta with this account.", Undo: "The account is active again.", Risk: "medium",
		Needs: []string{"okta.users.manage"}, Kinds: []string{"person_inactive", "inactive"}, Types: []string{"okta_user", "okta_service_user"}},
	{Key: "okta.deactivate_app", Platform: "okta", Name: "Deactivate the application", About: "The application can no longer get tokens, and nobody can sign in to it.",
		Stops: "Whatever still uses this application.", Undo: "The application is activated again.", Risk: "medium",
		Needs: []string{"okta.apps.manage"}, Kinds: []string{"inactive"}, Types: []string{"okta_service_app"}},
	{Key: "okta.revoke_token", Platform: "okta", Name: "Revoke the API token", About: "The token stops working for good.",
		Stops: "Whatever still uses this token.", Risk: "high",
		Needs: []string{"Super administrator, to revoke tokens of others"}, Kinds: []string{"unused_credential", "leaked"}, Types: []string{"okta_api_token"}},

	{Key: "kubernetes.no_token", Platform: "kubernetes", Name: "Stop mounting the token", About: "The service account gets automountServiceAccountToken: false. Pods that run now keep theirs until they restart.",
		Stops: "Pods that call the Kubernetes API as this account. It has no rights there, so they get nothing useful today.", Undo: "The setting from before is put back.", Risk: "low",
		Needs: []string{"get and patch on serviceaccounts"}, Kinds: []string{"automount"}, Types: []string{"k8s_service_account"}},

	{Key: "postgres.no_superuser", Platform: "postgres", Name: "Take the superuser attributes away", About: "The role loses SUPERUSER, CREATEROLE and BYPASSRLS. What it owns and what was granted to it stays.",
		Stops: "Statements that only a superuser may run, and tables it could only use because of it.", Undo: "The attributes it had are given back.", Risk: "high",
		Needs: []string{"SUPERUSER, which PostgreSQL asks for this change"}, Kinds: []string{"admin", "escalate"}, Types: []string{"pg_role"}},

	{Key: "vault.revoke_token", Platform: "vault", Name: "Revoke the token", About: "The token and everything that was made with it stop working for good.",
		Stops: "Whatever still uses this token.", Risk: "medium",
		Needs: []string{"update on auth/token/revoke-accessor", "update on auth/token/lookup-accessor"}, Kinds: []string{"root_token", "unused_credential", "leaked"}, Types: []string{"vault_token"}},

	{Key: "rabbitmq.no_admin", Platform: "rabbitmq", Name: "Take the administrator tag away", About: "The user loses the administrator tag. Its password and its rights on queues stay.",
		Stops: "This user opening the management pages as administrator.", Undo: "The tag is given back.", Risk: "medium",
		Needs: []string{"The administrator tag"}, Kinds: []string{"admin"}, Types: []string{"rmq_user"}},
	{Key: "rabbitmq.delete_guest", Platform: "rabbitmq", Name: "Delete the user guest", About: "The user that came with the installation is deleted.",
		Stops: "Whatever still connects as guest.", Risk: "high",
		Needs: []string{"The administrator tag"}, Kinds: []string{"guest_user"}, Types: []string{"rmq_user"}},

	{Key: "kong.delete_key", Platform: "kong", Name: "Delete the API key", About: "The key is deleted. The consumer and its other keys stay.",
		Stops: "Whatever still calls with this key.", Risk: "high",
		Needs: []string{"read and delete on /consumers"}, Kinds: []string{"leaked", "unused_credential"}, Types: []string{"kong_key_auth"}},
}

// QuickByKey finds one.
func QuickByKey(key string) *Quick {
	if i := slices.IndexFunc(Quicks, func(q Quick) bool { return q.Key == key }); i >= 0 {
		return &Quicks[i]
	}
	return nil
}

// QuickFor is the change that answers a control for one type of object, nil
// when a person has to do it.
func QuickFor(rule, typ string) *Quick {
	r := RuleByID(rule)
	if r == nil {
		return nil
	}
	for i := range Quicks {
		if q := &Quicks[i]; q.Platform == r.Platform && slices.Contains(q.Kinds, r.Kind) && slices.Contains(q.Types, typ) {
			if q.Key == "aws.deactivate_key" && (typ == "aws_iam_user") != (r.Kind == "two_keys") {
				continue // a user has keys to choose from only when it has two
			}
			return q
		}
	}
	return nil
}

// QuicksOf are the changes for one platform.
func QuicksOf(platform string) []Quick {
	out := []Quick{}
	for _, q := range Quicks {
		if q.Platform == platform {
			out = append(out, q)
		}
	}
	return out
}

// QuickMatch is one row of what can be fixed with one click.
type QuickMatch struct{ Rule, Type, Key string }

// QuickMatches lists every control and type for which there is a change, so
// that the database can filter by it.
var QuickMatches = func() (out []QuickMatch) {
	for _, r := range Rules {
		for _, q := range QuicksOf(r.Platform) {
			for _, t := range q.Types {
				if x := QuickFor(r.ID, t); x != nil && x.Key == q.Key {
					out = append(out, QuickMatch{r.ID, t, q.Key})
				}
			}
		}
	}
	return out
}()
