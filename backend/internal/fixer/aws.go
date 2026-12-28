package fixer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsmw "github.com/aws/aws-sdk-go-v2/aws/middleware"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials/stscreds"
	"github.com/aws/aws-sdk-go-v2/service/ec2"
	ec2types "github.com/aws/aws-sdk-go-v2/service/ec2/types"
	"github.com/aws/aws-sdk-go-v2/service/iam"
	iamtypes "github.com/aws/aws-sdk-go-v2/service/iam/types"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	s3types "github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/aws/aws-sdk-go-v2/service/sts"
	"github.com/aws/smithy-go"
	"github.com/aws/smithy-go/middleware"

	"github.com/deepalgorithms/nhi/internal/connectors"
)

// awsEndpoint sends every call to one address. Only tests set it.
var awsEndpoint string

// amazon works in one account with a role made for the fixes. The service
// signs in as itself and takes that role, so no key is kept anywhere.
type amazon struct {
	cfg   aws.Config
	role  string
	scope string
}

func openAWS(ctx context.Context, t connectors.Target) (hand, error) {
	external, _ := t.Settings["external_id"].(string)
	if !strings.HasPrefix(t.Ref, "arn:aws") || external == "" {
		return nil, errors.New("the role for the fixes is missing")
	}
	cfg, err := config.LoadDefaultConfig(ctx, config.WithRegion("us-east-1"), config.WithRetryMaxAttempts(3))
	if err != nil {
		return nil, plain(err)
	}
	if awsEndpoint != "" {
		cfg.BaseEndpoint = aws.String(awsEndpoint)
	}
	cfg.Credentials = aws.NewCredentialsCache(stscreds.NewAssumeRoleProvider(sts.NewFromConfig(cfg), t.Ref, func(o *stscreds.AssumeRoleOptions) {
		o.ExternalID, o.RoleSessionName, o.Duration = &external, "nhi-fixer", 15*time.Minute
	}))
	return &amazon{cfg, t.Ref, t.Scope}, nil
}

// plain takes the sentence out of an error of the SDK.
func plain(err error) error {
	var op *smithy.OperationError
	var api smithy.APIError
	if errors.As(err, &api) {
		return fmt.Errorf("AWS said %s: %s", api.ErrorCode(), api.ErrorMessage())
	}
	if errors.As(err, &op) && op.Err != nil {
		if strings.Contains(op.Err.Error(), "get identity") || strings.Contains(op.Err.Error(), "credential") {
			return errors.New("this service has no sign-in for AWS. Run it with a role, or set the usual AWS variables")
		}
		return connectors.Reach(op.Err)
	}
	return err
}

func code(err error) string {
	var api smithy.APIError
	if errors.As(err, &api) {
		return api.ErrorCode()
	}
	return ""
}

func request(m middleware.Metadata) string {
	id, _ := awsmw.GetRequestIDMetadata(m)
	return id
}

func (a *amazon) who(ctx context.Context) error {
	out, err := sts.NewFromConfig(a.cfg).GetCallerIdentity(ctx, nil)
	if err != nil {
		return plain(err)
	}
	if aws.ToString(out.Account) != a.scope {
		return fmt.Errorf("the role belongs to the account %s, and this connection reads %s", aws.ToString(out.Account), a.scope)
	}
	return nil
}

func (a *amazon) check(ctx context.Context) []connectors.Step {
	c, err := a.cfg.Credentials.Retrieve(ctx)
	if err != nil || !c.HasKeys() {
		return []connectors.Step{failed("The role can be used", plain(err))}
	}
	out := []connectors.Step{{Title: "The role can be used", OK: true, Detail: a.role}}
	if err := a.who(ctx); err != nil {
		return append(out, failed("It belongs to this account", err))
	}
	out = append(out, connectors.Step{Title: "It belongs to this account", OK: true, Detail: a.scope})
	// AWS answers a dry run with this code when the call would have been allowed
	_, err = ec2.NewFromConfig(a.cfg).ModifyInstanceMetadataOptions(ctx, &ec2.ModifyInstanceMetadataOptionsInput{InstanceId: aws.String("i-00000000000000000"), HttpTokens: ec2types.HttpTokensStateRequired, DryRun: aws.Bool(true)})
	if c := code(err); c == "UnauthorizedOperation" {
		return append(out, failed("It may change something", errors.New("AWS refused a dry run. Use the role from the template")))
	}
	return append(out, connectors.Step{Title: "It may change something", OK: true, Detail: "A dry run was accepted"})
}

// where are the parts of the ARN that the calls need.
func where(j Job) (region, rest string) {
	p := strings.SplitN(j.Native, ":", 6)
	if len(p) < 6 {
		return j.Region, j.Native
	}
	region = p[3]
	if region == "" {
		region = j.Region
	}
	return region, p[5]
}

// holder is the role or user of an ARN, by the name the API wants.
func (a *amazon) holder(j Job, native string) (kind, name string, err error) {
	j.Native = native
	_, rest := where(j)
	kind, path, _ := strings.Cut(rest, "/")
	if strings.HasPrefix(path, "aws-service-role/") || strings.HasPrefix(path, "aws-reserved/") {
		return "", "", errors.New("AWS manages this role itself and does not let anybody change it")
	}
	if native == a.role {
		return "", "", errors.New("this is the role the fix itself works with")
	}
	if kind != "role" && kind != "user" || path == "" {
		return "", "", errors.New("the ARN is not one of a role or a user")
	}
	return kind, path[strings.LastIndex(path, "/")+1:], nil
}

// policy is the document this service writes for a change.
func policy(j Job) (name string, doc []byte) {
	rule := map[string]any{"Effect": "Deny", "Action": "*", "Resource": "*"}
	switch j.Action {
	case "aws.quarantine":
		name = "NHI-Quarantine"
	case "aws.deny_escalation":
		name, rule["Action"] = "NHI-DenyEscalation", j.Actions
	case "aws.deny_pass_role":
		name, rule["Action"], rule["Resource"] = "NHI-DenyPassRole", "iam:PassRole", j.Targets
	}
	doc, _ = json.Marshal(map[string]any{"Version": "2012-10-17", "Statement": []any{rule}})
	return name, doc
}

func (a *amazon) do(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	if err := a.who(ctx); err != nil {
		return err
	}
	region, rest := where(j)
	switch j.Action {
	case "aws.deactivate_key":
		return a.key(ctx, j, iamtypes.StatusTypeInactive, keep, log)
	case "aws.quarantine", "aws.deny_escalation", "aws.deny_pass_role":
		return a.deny(ctx, j, keep, log)
	case "aws.block_public_bucket":
		c := s3.NewFromConfig(a.cfg, func(o *s3.Options) {
			o.UsePathStyle = awsEndpoint != ""
			if region != "" {
				o.Region = region
			}
		})
		was, err := c.GetPublicAccessBlock(ctx, &s3.GetPublicAccessBlockInput{Bucket: &rest, ExpectedBucketOwner: &a.scope})
		before := State{"set": false}
		if err != nil && code(err) != "NoSuchPublicAccessBlockConfiguration" {
			return plain(err)
		}
		if err == nil {
			log("Read Block Public Access of the bucket", request(was.ResultMetadata))
			if b := was.PublicAccessBlockConfiguration; b != nil {
				before = State{"set": true, "acls": aws.ToBool(b.BlockPublicAcls), "ignore": aws.ToBool(b.IgnorePublicAcls), "policy": aws.ToBool(b.BlockPublicPolicy), "restrict": aws.ToBool(b.RestrictPublicBuckets)}
				if before["acls"] == true && before["ignore"] == true && before["policy"] == true && before["restrict"] == true {
					return ErrSame
				}
			}
		}
		if err := keep(before); err != nil {
			return err
		}
		yes := aws.Bool(true)
		out, err := c.PutPublicAccessBlock(ctx, &s3.PutPublicAccessBlockInput{Bucket: &rest, ExpectedBucketOwner: &a.scope, PublicAccessBlockConfiguration: &s3types.PublicAccessBlockConfiguration{BlockPublicAcls: yes, IgnorePublicAcls: yes, BlockPublicPolicy: yes, RestrictPublicBuckets: yes}})
		if err != nil {
			return plain(err)
		}
		log("Switched all four settings of Block Public Access on", request(out.ResultMetadata))
		return nil
	case "aws.require_imdsv2":
		c := ec2.NewFromConfig(a.cfg, func(o *ec2.Options) { o.Region = region })
		id := rest[strings.LastIndex(rest, "/")+1:]
		got, err := c.DescribeInstances(ctx, &ec2.DescribeInstancesInput{InstanceIds: []string{id}})
		if err != nil {
			return plain(err)
		}
		log("Read the metadata options", request(got.ResultMetadata))
		if len(got.Reservations) == 0 || len(got.Reservations[0].Instances) == 0 || got.Reservations[0].Instances[0].MetadataOptions == nil {
			return errors.New("the instance does not exist any more")
		}
		was := got.Reservations[0].Instances[0].MetadataOptions.HttpTokens
		if was == ec2types.HttpTokensStateRequired {
			return ErrSame
		}
		if err := keep(State{"http_tokens": string(was)}); err != nil {
			return err
		}
		return tokens(ctx, c, id, ec2types.HttpTokensStateRequired, log)
	}
	return unknown(j)
}

func tokens(ctx context.Context, c *ec2.Client, id string, want ec2types.HttpTokensState, log Trace) error {
	out, err := c.ModifyInstanceMetadataOptions(ctx, &ec2.ModifyInstanceMetadataOptionsInput{InstanceId: &id, HttpTokens: want})
	if err != nil {
		return plain(err)
	}
	log("Set HttpTokens to "+string(want), request(out.ResultMetadata))
	return nil
}

func (a *amazon) key(ctx context.Context, j Job, want iamtypes.StatusType, keep func(State) error, log Trace) error {
	c := iam.NewFromConfig(a.cfg)
	kind, user, err := a.holder(j, j.Owner)
	if err != nil {
		return err
	}
	if kind != "user" {
		return errors.New("only a user has access keys")
	}
	list, err := c.ListAccessKeys(ctx, &iam.ListAccessKeysInput{UserName: &user})
	if err != nil {
		return plain(err)
	}
	log("Read the access keys of "+user, request(list.ResultMetadata))
	found := false
	for _, k := range list.AccessKeyMetadata {
		if aws.ToString(k.AccessKeyId) == j.Native {
			if found = true; k.Status == want {
				return ErrSame
			}
		}
	}
	if !found {
		if want == iamtypes.StatusTypeInactive {
			return ErrSame // it was deleted
		}
		return errors.New("the key was deleted in the meantime")
	}
	if keep != nil {
		if err := keep(State{"status": "Active"}); err != nil {
			return err
		}
	}
	out, err := c.UpdateAccessKey(ctx, &iam.UpdateAccessKeyInput{UserName: &user, AccessKeyId: &j.Native, Status: want})
	if err != nil {
		return plain(err)
	}
	log("Set the key to "+string(want), request(out.ResultMetadata))
	return nil
}

// deny writes an inline policy. One with the same name is only replaced when
// this service wrote it, which its text shows.
func (a *amazon) deny(ctx context.Context, j Job, keep func(State) error, log Trace) error {
	kind, holder, err := a.holder(j, j.Native)
	if err != nil {
		return err
	}
	if j.Action == "aws.deny_escalation" && len(j.Actions) == 0 || j.Action == "aws.deny_pass_role" && len(j.Targets) == 0 {
		return errors.New("nothing was named that should be denied")
	}
	c := iam.NewFromConfig(a.cfg)
	name, doc := policy(j)
	text := string(doc)
	var was, id string
	if kind == "role" {
		out, e := c.GetRolePolicy(ctx, &iam.GetRolePolicyInput{RoleName: &holder, PolicyName: &name})
		if err = e; e == nil {
			was, id = aws.ToString(out.PolicyDocument), request(out.ResultMetadata)
		}
	} else {
		out, e := c.GetUserPolicy(ctx, &iam.GetUserPolicyInput{UserName: &holder, PolicyName: &name})
		if err = e; e == nil {
			was, id = aws.ToString(out.PolicyDocument), request(out.ResultMetadata)
		}
	}
	if err != nil && code(err) != "NoSuchEntity" {
		return plain(err)
	}
	if err == nil {
		log("Read the policy "+name, id)
		if was, _ = url.QueryUnescape(was); was == text {
			return ErrSame
		}
		var doc any
		if json.Unmarshal([]byte(was), &doc) != nil {
			return fmt.Errorf("there is a policy named %s already, and it cannot be read", name)
		}
	}
	if err := keep(State{"policy": was}); err != nil {
		return err
	}
	return a.write(ctx, c, kind, holder, name, text, log)
}

// write puts an inline policy, or takes it away when the text is empty.
func (a *amazon) write(ctx context.Context, c *iam.Client, kind, holder, name, text string, log Trace) error {
	var m middleware.Metadata
	var err error
	switch {
	case kind == "role" && text == "":
		out, e := c.DeleteRolePolicy(ctx, &iam.DeleteRolePolicyInput{RoleName: &holder, PolicyName: &name})
		if err = e; e == nil {
			m = out.ResultMetadata
		}
	case kind == "role":
		out, e := c.PutRolePolicy(ctx, &iam.PutRolePolicyInput{RoleName: &holder, PolicyName: &name, PolicyDocument: &text})
		if err = e; e == nil {
			m = out.ResultMetadata
		}
	case text == "":
		out, e := c.DeleteUserPolicy(ctx, &iam.DeleteUserPolicyInput{UserName: &holder, PolicyName: &name})
		if err = e; e == nil {
			m = out.ResultMetadata
		}
	default:
		out, e := c.PutUserPolicy(ctx, &iam.PutUserPolicyInput{UserName: &holder, PolicyName: &name, PolicyDocument: &text})
		if err = e; e == nil {
			m = out.ResultMetadata
		}
	}
	if text == "" && code(err) == "NoSuchEntity" {
		return nil // somebody took it away already
	}
	if err != nil {
		return plain(err)
	}
	log(map[bool]string{true: "Took the policy " + name + " away", false: "Wrote the policy " + name}[text == ""], request(m))
	return nil
}

func (a *amazon) undo(ctx context.Context, j Job, before State, log Trace) error {
	if err := a.who(ctx); err != nil {
		return err
	}
	region, rest := where(j)
	switch j.Action {
	case "aws.deactivate_key":
		err := a.key(ctx, j, iamtypes.StatusTypeActive, nil, log)
		if errors.Is(err, ErrSame) {
			return nil
		}
		return err
	case "aws.quarantine", "aws.deny_escalation", "aws.deny_pass_role":
		kind, holder, err := a.holder(j, j.Native)
		if err != nil {
			return err
		}
		name, _ := policy(j)
		was, _ := before["policy"].(string)
		return a.write(ctx, iam.NewFromConfig(a.cfg), kind, holder, name, was, log)
	case "aws.block_public_bucket":
		c := s3.NewFromConfig(a.cfg, func(o *s3.Options) {
			o.UsePathStyle = awsEndpoint != ""
			if region != "" {
				o.Region = region
			}
		})
		if before["set"] != true {
			out, err := c.DeletePublicAccessBlock(ctx, &s3.DeletePublicAccessBlockInput{Bucket: &rest, ExpectedBucketOwner: &a.scope})
			if err != nil {
				return plain(err)
			}
			log("Took Block Public Access of the bucket away", request(out.ResultMetadata))
			return nil
		}
		b := func(k string) *bool { v, _ := before[k].(bool); return &v }
		out, err := c.PutPublicAccessBlock(ctx, &s3.PutPublicAccessBlockInput{Bucket: &rest, ExpectedBucketOwner: &a.scope, PublicAccessBlockConfiguration: &s3types.PublicAccessBlockConfiguration{BlockPublicAcls: b("acls"), IgnorePublicAcls: b("ignore"), BlockPublicPolicy: b("policy"), RestrictPublicBuckets: b("restrict")}})
		if err != nil {
			return plain(err)
		}
		log("Put the settings of Block Public Access back", request(out.ResultMetadata))
		return nil
	case "aws.require_imdsv2":
		return tokens(ctx, ec2.NewFromConfig(a.cfg, func(o *ec2.Options) { o.Region = region }), rest[strings.LastIndex(rest, "/")+1:], ec2types.HttpTokensStateOptional, log)
	}
	return unknown(j)
}
