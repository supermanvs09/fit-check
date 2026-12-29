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
const ownPosture = "console_"

const theirs = "scanner_"

// The scanner numbers its findings with uuid. This service uses text.
const scannedSQL = `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'ispm_nhi_findings' AND column_name = 'finding_id' AND data_type = 'uuid')`

// Table is the real name of a table in this schema.
func (s Schema) Table(name string) string {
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
