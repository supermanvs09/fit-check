package api

import (
	"encoding/json"
	"slices"
	"strings"
)

// The stages of an attack, in the order of MITRE ATT&CK for enterprise.
var stages = []string{"reconnaissance", "resource_development", "initial_access", "execution", "persistence", "privilege_escalation", "defense_evasion", "credential_access", "discovery", "lateral_movement", "collection", "command_and_control", "exfiltration", "impact"}

// The techniques that rules about identities use. A technique may belong to
// more than one stage; here it stands for the one it is mostly seen in. The
// detection engine's own stage, where it gives one, comes first.
var stageOf = map[string]string{
	"T1595": "reconnaissance", "T1589": "reconnaissance", "T1590": "reconnaissance", "T1583": "resource_development", "T1586": "resource_development",
	"T1078": "initial_access", "T1133": "initial_access", "T1190": "initial_access", "T1199": "initial_access", "T1566": "initial_access", "T1195": "initial_access",
	"T1059": "execution", "T1053": "execution", "T1047": "execution", "T1204": "execution", "T1569": "execution", "T1072": "execution", "T1677": "execution", "T1610": "execution", "T1609": "execution", "T1648": "execution",
	"T1098": "persistence", "T1136": "persistence", "T1543": "persistence", "T1547": "persistence", "T1505": "persistence", "T1137": "persistence",
	"T1068": "privilege_escalation", "T1134": "privilege_escalation", "T1484": "privilege_escalation", "T1548": "privilege_escalation", "T1611": "privilege_escalation",
	"T1562": "defense_evasion", "T1685": "defense_evasion", "T1686": "defense_evasion", "T1070": "defense_evasion", "T1564": "defense_evasion", "T1550": "defense_evasion", "T1207": "defense_evasion", "T1222": "defense_evasion", "T1112": "defense_evasion", "T1036": "defense_evasion", "T1218": "defense_evasion", "T1578": "defense_evasion",
	"T1110": "credential_access", "T1003": "credential_access", "T1558": "credential_access", "T1621": "credential_access", "T1528": "credential_access", "T1539": "credential_access", "T1552": "credential_access", "T1555": "credential_access", "T1556": "credential_access", "T1557": "credential_access", "T1606": "credential_access", "T1649": "credential_access", "T1187": "credential_access", "T1212": "credential_access",
	"T1087": "discovery", "T1069": "discovery", "T1018": "discovery", "T1482": "discovery", "T1046": "discovery", "T1135": "discovery", "T1201": "discovery", "T1526": "discovery", "T1538": "discovery", "T1580": "discovery", "T1033": "discovery", "T1613": "discovery", "T1615": "discovery", "T1049": "discovery",
	"T1021": "lateral_movement", "T1570": "lateral_movement", "T1534": "lateral_movement", "T1210": "lateral_movement", "T1563": "lateral_movement",
	"T1114": "collection", "T1213": "collection", "T1530": "collection", "T1005": "collection", "T1039": "collection", "T1560": "collection",
	"T1071": "command_and_control", "T1090": "command_and_control", "T1105": "command_and_control", "T1219": "command_and_control", "T1572": "command_and_control",
	"T1041": "exfiltration", "T1048": "exfiltration", "T1567": "exfiltration", "T1537": "exfiltration",
	"T1486": "impact", "T1485": "impact", "T1490": "impact", "T1489": "impact", "T1531": "impact", "T1496": "impact", "T1498": "impact",
	// more exact than their family
	"T1098.003": "privilege_escalation", "T1098.007": "privilege_escalation", "T1098.006": "privilege_escalation", "T1078.002": "initial_access",
}

// stage says where in an attack something belongs, "" if nobody can tell.
func stage(tactic, technique string) string {
	t := strings.NewReplacer(" ", "_", "-", "_", "&", "and").Replace(strings.ToLower(strings.TrimSpace(tactic)))
	if i := slices.Index([]string{"ta0043", "ta0042", "ta0001", "ta0002", "ta0003", "ta0004", "ta0005", "ta0006", "ta0007", "ta0008", "ta0009", "ta0011", "ta0010", "ta0040"}, t); i >= 0 {
		return stages[i]
	}
	if slices.Contains([]string{"defence_evasion", "stealth", "defense_impairment", "ta0112"}, t) { // ATT&CK split it in two in 2026
		t = "defense_evasion"
	}
	if slices.Contains(stages, t) {
		return t
	}
	id := strings.ToUpper(strings.TrimSpace(technique))
	if s := stageOf[id]; s != "" {
		return s
	}
	family, _, _ := strings.Cut(id, ".")
	return stageOf[family]
}

// stagesOf are the stages of some steps, in the order of an attack.
func stagesOf(steps any) []string {
	list, _ := steps.([]any)
	has := map[string]bool{}
	for _, x := range list {
		if m, ok := x.(obj); ok {
			has[stage(str(m["tactic"]), str(m["mitre_id"]))] = true
		}
	}
	out := []string{}
	for _, s := range stages {
		if has[s] {
			out = append(out, s)
		}
	}
	return out
}

func techniquesOf(of []string) []string {
	out := []string{}
	for id, s := range stageOf {
		if !strings.Contains(id, ".") && slices.Contains(of, s) {
			out = append(out, id)
		}
	}
	slices.Sort(out)
	return out
}

// entities is what a rule saw beside the account: from where, and what it was
// done to.
type entities struct {
	IP      string `json:"ip,omitempty"`
	From    string `json:"from,omitempty"` // the machine it came from
	To      string `json:"to,omitempty"`   // the machine it reached
	Target  string `json:"target,omitempty"`
	User    string `json:"user,omitempty"` // the account it was done to
	Country string `json:"country,omitempty"`
}

// entitiesOf reads them from whichever shape they are kept in: an object with
// names, or a list of {type, value}. JSON may also be kept as a text.
func entitiesOf(v any) entities {
	var e entities
	if s, ok := v.(string); ok {
		if json.Unmarshal([]byte(s), &v) != nil {
			return e
		}
	}
	put := func(key string, v any) {
		if l, ok := v.([]any); ok && len(l) > 0 {
			v = l[0]
		}
		s := strings.TrimSpace(str(v))
		if s == "" {
			return
		}
		var to *string
		switch strings.NewReplacer("-", "_", " ", "_").Replace(strings.ToLower(key)) {
		case "source_ip", "src_ip", "ip", "ip_address", "client_ip", "source_address":
			to = &e.IP
		case "source_host", "src_host", "source_machine", "source_computer", "workstation", "from_host", "source_hostname":
			to = &e.From
		case "target_host", "dest_host", "destination_host", "target_machine", "host", "hostname", "machine", "computer", "to_host", "target_computer", "destination":
			to = &e.To
		case "target_user", "target_account", "victim", "target_username":
			to = &e.User
		case "target", "resource", "app", "application", "target_resource", "object", "mailbox":
			to = &e.Target
		case "country", "source_country", "location":
			to = &e.Country
		default:
			return
		}
		if *to == "" {
			*to = s
		}
	}
	switch x := v.(type) {
	case obj:
		keys := make([]string, 0, len(x))
		for k := range x {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		for _, k := range keys {
			put(k, x[k])
		}
	case []any:
		for _, y := range x {
			if m, ok := y.(obj); ok {
				val := m["value"]
				if val == nil {
					val = m["name"]
				}
				role := str(m["role"])
				if role != "" && !strings.Contains(role, "_") {
					role += "_" + str(m["type"])
				}
				if role == "" {
					role = str(m["type"])
				}
				put(role, val)
			}
		}
	}
	return e
}
