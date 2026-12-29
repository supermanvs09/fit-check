package catalog

import (
	"regexp"
	"slices"
	"testing"
)

func TestAttacks(t *testing.T) {
	number, seen := regexp.MustCompile(`^T1\d{3}(\.\d{3})?$`), map[string]string{}
	for _, a := range attacks {
		if a.Name == "" || a.About == "" || a.Gain == "" || a.Watch == "" || len(a.Holds) == 0 || !number.MatchString(a.Mitre) {
			t.Errorf("%s says too little", a.Key)
		}
		if byKey[a.Key].Name != a.Name {
			t.Errorf("%s is there twice", a.Key)
		}
		for _, h := range a.Holds {
			if h.Kind == "" || h.Text == "" {
				t.Errorf("%s: a hold without words: %v", a.Key, h)
			}
		}
		for _, id := range a.Also {
			if k := a.Platform + " " + id; seen[k] != "" {
				t.Errorf("%s is claimed by %s and %s", k, seen[k], a.Key)
			} else {
				seen[k] = a.Key
			}
			if !number.MatchString(id) {
				t.Errorf("%s: %s is no technique", a.Key, id)
			}
		}
		for _, n := range a.Next {
			if byKey[n] == nil || n == a.Key {
				t.Errorf("%s leads to %s, which does not exist", a.Key, n)
			}
		}
	}
	// The chain everybody knows.
	for i, k := range []string{"ad.lsass", "ad.dcsync"} {
		if !slices.Contains(byKey[k].Next, []string{"ad.dcsync", "ad.golden"}[i]) {
			t.Errorf("%s does not lead on", k)
		}
	}
	if AttackOf("eks", "t1552.007").Key != "k8s.secrets" || AttackOf("active_directory", "T1021.099").Key != "ad.move" || AttackOf("okta", "") != nil || AttackOf("nowhere", "T1078") != nil {
		t.Error("the attack behind a rule")
	}
	for name, want := range map[string]string{"RESET_KRBTGT": "krbtgt", "Disable the account": "account", "Take away the administrator role": "role", "Revoke the API token": "token", "End all sessions": "sessions", "Block the address": "", "Remove the new secret": "extra", "Isolate the machine": "machine", "Remove the consent": "consent", "Ask for a new password": "password", "Change every secret that was read": "secrets", "Deactivate the access key": "secret", "Tell the owners of the mailboxes": "warn"} {
		if got := KindOf(name); got != want {
			t.Errorf("%q does %q, want %q", name, got, want)
		}
	}
}

// Every attack has its place in the story, and what is not known gets one by its stage.
func TestReach(t *testing.T) {
	for _, a := range Attacks() {
		if reach[a.Key] == 0 {
			t.Errorf("%s: nobody said how far it brings the attacker", a.Key)
		}
	}
	for k := range reach {
		if AttackBy(k) == nil {
			t.Errorf("%s is not in the catalogue", k)
		}
	}
	for stage, want := range map[string]int{"initial_access": In, "": In, "lateral_movement": Further, "privilege_escalation": Admin, "impact": Damage} {
		if got := ReachOf("", stage); got != want {
			t.Errorf("%q: %d, want %d", stage, got, want)
		}
	}
}
