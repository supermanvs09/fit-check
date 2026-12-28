// Package migrations carries the SQL files inside the binary.
package migrations

import "embed"

//go:embed registry/*.sql tenant/*.sql
var Files embed.FS
