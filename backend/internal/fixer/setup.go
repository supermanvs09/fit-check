package fixer

import (
	"fmt"
	"slices"
	"strings"

	"github.com/deepalgorithms/nhi/internal/catalog"
	"github.com/deepalgorithms/nhi/internal/connectors"
)

// Setup is how a person makes the access for the fixes on a platform.
type Setup struct {
	Kind string `json:"kind"` // role: an AWS role; secret: a reference to a secret
	Text string `json:"text"` // to run or to hand to an administrator
	File string `json:"file"`
	Note string `json:"note"`
	Hint string `json:"hint"` // an example of what is entered
}

// SetupFor writes it for one connection, with no more rights than its changes need.
func SetupFor(platform, scope, external, workspace string, actions []string) *Setup {
	name := connectors.WriterPrefix(workspace) + strings.ToUpper(platform)
	s := &Setup{Kind: "secret", Hint: "env:" + name}
	switch platform {
	case "aws":
		var needs []string
		for _, q := range catalog.QuicksOf("aws") {
			if slices.Contains(actions, q.Key) {
				needs = append(needs, q.Needs...)
			}
		}
		slices.Sort(needs)
		needs = slices.Compact(needs)
		list := ""
		for _, n := range needs {
			list += "                  - " + n + "\n"
		}
		if list == "" {
			list = "                  - sts:GetCallerIdentity\n"
		}
		return &Setup{Kind: "role", File: "nhi-fixer-role.yaml", Hint: "arn:aws:iam::" + scope + ":role/nhi-fixer",
			Note: "Create this stack in the account " + scope + ". It makes one role that only this service can take, and only with the external ID.",
			Text: fmt.Sprintf(`AWSTemplateFormatVersion: "2010-09-09"
Description: Role for the one-click fixes of NHI Security. It can do only what is listed here.
Parameters:
  ServiceRoleArn:
    Type: String
    Description: The ARN of the role this service runs with
Resources:
  Fixer:
    Type: AWS::IAM::Role
    Properties:
      RoleName: nhi-fixer
      MaxSessionDuration: 3600
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal: { AWS: !Ref ServiceRoleArn }
            Action: sts:AssumeRole
            Condition: { StringEquals: { "sts:ExternalId": "%s" } }
      Policies:
        - PolicyName: fixes
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Effect: Allow
                Action:
%s                Resource: "*"
              - Effect: Deny
                Action: "iam:*"
                Resource:
                  - !Sub "arn:${AWS::Partition}:iam::${AWS::AccountId}:role/nhi-fixer"
                  - !Sub "arn:${AWS::Partition}:iam::${AWS::AccountId}:role/aws-service-role/*"
                  - !Sub "arn:${AWS::Partition}:iam::${AWS::AccountId}:role/aws-reserved/*"
Outputs:
  RoleArn:
    Value: !GetAtt Fixer.Arn
`, external, list)}
	case "kubernetes":
		s.File, s.Note = "nhi-fixer.yaml", "Apply this, then store a token of the account nhi-fixer on the server under the name below."
		s.Text = `apiVersion: v1
kind: Namespace
metadata: { name: nhi-security }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: nhi-fixer, namespace: nhi-security }
automountServiceAccountToken: false
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: nhi-fixer }
rules:
  - apiGroups: [""]
    resources: ["serviceaccounts"]
    verbs: ["get", "patch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: nhi-fixer }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: nhi-fixer }
subjects:
  - { kind: ServiceAccount, name: nhi-fixer, namespace: nhi-security }
`
	case "postgres":
		s.File, s.Note = "nhi-fixer.sql", "Only a superuser can take SUPERUSER away from a role, so this one needs it. Store it on the server as user:password, and let it in only from the address of this service."
		s.Text = "CREATE ROLE nhi_fixer LOGIN SUPERUSER CONNECTION LIMIT 2;\n\\password nhi_fixer\n"
	case "vault":
		s.File, s.Note = "nhi-fixer.hcl", "Write this policy, make a token with it, and store the token on the server under the name below."
		s.Text = `path "auth/token/lookup-accessor" { capabilities = ["update"] }
path "auth/token/revoke-accessor" { capabilities = ["update"] }

# vault policy write nhi-fixer nhi-fixer.hcl
# vault token create -policy=nhi-fixer -period=768h -orphan
`
	case "rabbitmq":
		s.File, s.Note = "nhi-fixer.sh", "RabbitMQ lets only administrators change users. The user gets no rights on queues. Store it on the server as user:password."
		s.Text = "rabbitmqctl add_user nhi-fixer\nrabbitmqctl set_user_tags nhi-fixer administrator\n"
	case "kong":
		s.File, s.Note = "nhi-fixer.sh", "With role-based access of Kong Enterprise. Store the token on the server under the name below."
		s.Text = `kong_admin=https://localhost:8444
curl -X POST $kong_admin/rbac/roles -d name=nhi-fixer
curl -X POST $kong_admin/rbac/roles/nhi-fixer/endpoints -d endpoint=/consumers/* -d actions=read,delete
curl -X POST $kong_admin/rbac/users -d name=nhi-fixer --data-urlencode "user_token=$NEW_TOKEN"
curl -X POST $kong_admin/rbac/users/nhi-fixer/roles -d roles=nhi-fixer
`
	case "entra":
		s.File, s.Note = "nhi-fixer.sh", "Give the application admin consent, then store it on the server as client ID:client secret."
		s.Text = `az ad app create --display-name nhi-fixer --sign-in-audience AzureADMyOrg
# Microsoft Graph, application permissions:
#   Application.ReadWrite.All
#   User.EnableDisableAccount.All
#   User.Read.All
az ad app permission admin-consent --id APP_ID
`
	case "okta":
		s.File, s.Note = "nhi-fixer.txt", "An API token has the rights of the administrator who makes it. Store it on the server under the name below."
		s.Text = `1. Make a service account and give it the roles Group Administrator and Application Administrator.
2. Sign in as this account, open Security, API, Tokens, and create a token named nhi-fixer.
3. Limit the token to the network zone of this service.
`
	default:
		return nil
	}
	return s
}

// CheckRef refuses an access that cannot be right.
func CheckRef(platform, workspace, scope, ref, reader string) error {
	if platform == "aws" {
		p := strings.SplitN(ref, ":", 6)
		if len(p) != 6 || p[0] != "arn" || !strings.HasPrefix(p[1], "aws") || p[2] != "iam" || !strings.HasPrefix(p[5], "role/") || len(ref) > 512 {
			return fmt.Errorf("enter the ARN of the role, such as arn:aws:iam::%s:role/nhi-fixer", scope)
		}
		if p[4] != scope {
			return fmt.Errorf("the role has to be in the account %s", scope)
		}
		return nil
	}
	if ref == reader {
		return fmt.Errorf("the fixes need an access of their own, not the one that reads")
	}
	return connectors.CheckWriterRef(workspace, ref)
}
