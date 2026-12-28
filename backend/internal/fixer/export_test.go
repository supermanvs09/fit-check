package fixer

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/deepalgorithms/nhi/internal/store"
)

// Pretend changes the example there and back again.
func Pretend(ctx context.Context, tx pgx.Tx, s store.Schema, tenant string, j Job, undo bool) error {
	h, kept, log := &pretend{tx, s, tenant}, State{}, func(string, string) {}
	if err := h.do(ctx, j, func(b State) error { kept = b; return nil }, log); err != nil || !undo {
		return err
	}
	return h.undo(ctx, j, kept, log)
}
