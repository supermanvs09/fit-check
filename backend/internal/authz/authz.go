// Package authz says which role may do what. Routes ask for a capability,
// never for a role, so a role's reach is changed in one place.
package authz

import (
	"sort"
	"strings"
)

// Role is one of the four console roles.
type Role string

// The roles, widest first.
const (
	Admin    Role = "admin"
	Operator Role = "operator"
	Analyst  Role = "analyst"
	Viewer   Role = "viewer"
)

// Roles in order of reach.
var Roles = []Role{Admin, Operator, Analyst, Viewer}

// Capability is one thing a role may do.
type Capability string

// The capabilities.
const (
	Read         Capability = "read"         // every screen
	Export       Capability = "export"       // download tables and reports
	Write        Capability = "write"        // work findings, alerts, plans, threat investigation
	Operate      Capability = "operate"      // run syncs and checks
	Approve      Capability = "approve"      // second review of a plan
	Policies     Capability = "policies"     // checks on or off, trusted accounts
	Integrations Capability = "integrations" // connect and remove platforms
	Exposure     Capability = "exposure"     // leaked secrets
	Users        Capability = "users"        // people and their roles
	Waive        Capability = "waive"        // say that a mitigation of an incident is not needed
	AuditAll     Capability = "audit.all"    // everyone's entries, not only one's own
)

var grants = map[Capability][]Role{
	Read:         {Admin, Operator, Analyst, Viewer},
	Export:       {Admin, Operator, Analyst, Viewer},
	Write:        {Admin, Analyst},
	Operate:      {Admin, Analyst},
	Approve:      {Admin, Operator},
	Policies:     {Admin, Operator},
	Integrations: {Admin},
	Exposure:     {Admin},
	Users:        {Admin},
	Waive:        {Admin},
	AuditAll:     {Admin, Operator},
}

// aliases are the spellings a registry may hold. Anything else is a viewer:
// a typo must never grant more.
var aliases = map[string]Role{
	"admin": Admin, "sec_admin": Admin, "super_admin": Admin, "owner": Admin, "administrator": Admin,
	"operator": Operator, "approver": Operator, "reviewer": Operator, "manager": Operator,
	"analyst": Analyst, "security": Analyst, "sec_analyst": Analyst,
	"viewer": Viewer,
}

// Normalize turns what the registry holds into a role.
func Normalize(s string) Role {
	if r, ok := aliases[strings.ToLower(strings.TrimSpace(s))]; ok {
		return r
	}
	return Viewer
}

// Known reports whether s is exactly one of the four roles.
func Known(s string) bool {
	for _, r := range Roles {
		if string(r) == s {
			return true
		}
	}
	return false
}

// Can reports whether the role holds the capability.
func Can(r Role, c Capability) bool {
	for _, g := range grants[c] {
		if g == r {
			return true
		}
	}
	return false
}

// Capabilities lists what a role holds, for the console to show the right buttons.
func Capabilities(r Role) []Capability {
	var out []Capability
	for c := range grants {
		if Can(r, c) {
			out = append(out, c)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}
