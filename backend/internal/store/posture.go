package store

import "strings"

// The company may have a posture scanner of its own, the ISPM engine. It keeps
// its results in tables named ispm_…, and so does this service, with other
// types and more columns. Two services must not write the same tables. Where
// the tables of the scanner are found, the ones of this service are called
// console_ispm_… and the scanner's are only read:
//
//	{ispm_nhi_findings}          app.console_ispm_nhi_findings
//	{scanner_ispm_nhi_findings}  app.ispm_nhi_findings
//
// What the scanner found is taken over after each of its scans
// (internal/engine/scanner.go).
// Fixes are the same story: see ownFixes.
const ownPosture = "console_"

const theirs = "scanner_"

// The scanner numbers its findings with uuid. This service uses text.
const scannedSQL = `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'ispm_nhi_findings' AND column_name = 'finding_id' AND data_type = 'uuid')`

// ownFixes are the tables of this service that would have the same name as those
// of the company's remediator, which carries out fixes of its own.
var ownFixes = map[string]bool{"remediation_guides": true, "remediation_plans": true, "remediation_approvals": true, "remediation_events": true, "remediation_runs": true}

// Table is the real name of a table in this schema.
func (s Schema) Table(name string) string {
	if ownFixes[name] {
		return ownPosture + name
	}
	if t, ok := strings.CutPrefix(name, theirs); ok && strings.HasPrefix(t, "ispm_") {
		return t
	}
	if strings.HasPrefix(name, "ispm_") && s.Scanned() {
		return ownPosture + name
	}
	return name
}

// Scanned reports whether the company's own posture scanner works here.
func (s Schema) Scanned() bool {
	seen.RLock()
	defer seen.RUnlock()
	return seen.scanned[s.name]
}
