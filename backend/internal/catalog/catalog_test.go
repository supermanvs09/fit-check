package catalog

import (
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
)

// The sign-in page names three numbers. They have to be the ones of this catalogue.
func TestSignInPageCountsRight(t *testing.T) {
	page, err := os.ReadFile("../../../frontend/src/components/gate.tsx")
	if err != nil {
		t.Skip("the web app is not beside the service")
	}
	standards := map[string]bool{}
	for _, r := range Rules {
		for _, tag := range r.Tags {
			standards[strings.Fields(tag)[0]] = true
		}
	}
	want := fmt.Sprintf(`[["%d", "platforms"], ["%d", "security checks"], ["%d", "standards"]]`, len(Platforms), len(Rules), len(standards))
	if !strings.Contains(string(page), want) {
		t.Errorf("the sign-in page should say %s", want)
	}
}

func TestCatalogueHoldsTogether(t *testing.T) {
	seen := map[string]bool{}
	for _, r := range Rules {
		if seen[r.ID] {
			t.Errorf("%s twice", r.ID)
		}
		seen[r.ID] = true
		if PillarOf(r.Category) == "" || Penalty[r.Severity] == 0 || len(r.Steps) == 0 || !slices.Contains([]string{"low", "medium", "high"}, r.RiskLevel) {
			t.Errorf("%s is incomplete", r.ID)
		}
		for _, ty := range r.Types {
			if !slices.ContainsFunc(SubjectTypes, func(s SubjectType) bool { return s.Platform == r.Platform && s.Type == ty }) {
				t.Errorf("%s: %s has no type %s", r.ID, r.Platform, ty)
			}
		}
	}
	values := map[string]bool{}
	for _, s := range SubjectTypes {
		p := ByKey(s.Platform)
		if p == nil {
			t.Fatalf("no platform %s", s.Platform)
		}
		for _, v := range s.Values {
			if values[v] {
				t.Errorf("%s belongs to two types", v)
			}
			values[v] = true
			if p.Types[v] == "" {
				t.Errorf("%s has no name", v)
			}
		}
	}
	for _, p := range Platforms {
		n := 0
		for _, r := range Rules {
			if r.Platform == p.Key {
				n++
			}
		}
		t.Logf("%-11s %d checks", p.Key, n)
		if strings.TrimSpace(p.About) == "" || len(p.Setup) == 0 {
			t.Errorf("%s has no set-up", p.Key)
		}
	}
	t.Logf("%d checks, %d ideas", len(Rules), len(bases))
}
