package worker

import (
	"context"
	"log/slog"
	"time"

	"github.com/deepalgorithms/nhi/internal/fixer"
	"github.com/deepalgorithms/nhi/internal/store"
)

const fixTick = 10 * time.Second

// Fixes carries out what was approved. It has a loop of its own, because
// nobody who approved a fix should wait until a large platform has been read.
func (w *Worker) Fixes(ctx context.Context) {
	for {
		list, err := w.db.Tenants(ctx)
		if err != nil && ctx.Err() == nil {
			slog.Error("one-click fix", "err", err)
		}
		for _, t := range list {
			if err := w.FixAll(ctx, t); err != nil && ctx.Err() == nil {
				slog.Error("one-click fix", "workspace", t.Slug, "err", err)
			}
		}
		t := time.NewTimer(fixTick)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-t.C:
		case <-w.fix:
			t.Stop()
		}
	}
}

// FixAll carries out everything that waits in one workspace.
func (w *Worker) FixAll(ctx context.Context, t *store.Tenant) error {
	for ctx.Err() == nil {
		did, changed, err := fixer.RunOne(ctx, w.db, w.cfg, t)
		if err != nil || !did {
			return err
		}
		w.Changed(t.ID)
		if changed {
			w.Rescore(t) // an example is proved at once; a platform is read first
		}
	}
	return ctx.Err()
}
