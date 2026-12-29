package catalog

// Facts and columns of an object that open or close something. A change of one
// of them is a change of what somebody can do; every other one is housekeeping.
var (
	// Opens lists what gives access while it is true.
	Opens = []string{"is_privileged", "is_admin", "is_admin_grant", "is_public", "is_enabled", "is_plaintext", "is_long_lived", "automount_token", "console_access"}
	// Guards lists what protects while it is true.
	Guards = []string{"imds_v2_required", "mfa", "network_limited", "external_id", "is_eligible_only"}
	// Limits lists what protects by being there at all.
	Limits = []string{"conditions", "trust_condition", "bound_network_cidr"}
)
