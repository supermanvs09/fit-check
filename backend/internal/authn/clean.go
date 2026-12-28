package authn

import (
	"context"
	"log/slog"
	"time"
)

// Clean removes sessions and refresh tokens a month after they ended. The
// audit log keeps who signed in and when.
func (s *Service) Clean(ctx context.Context) {
	t := time.NewTicker(6 * time.Hour)
	defer t.Stop()
	for {
		if _, err := s.db.Pool.Exec(ctx, s.db.Registry.SQL("DELETE FROM {user_session} WHERE expires_at < now() - interval '30 days' OR revoked_at < now() - interval '30 days'")); err != nil && ctx.Err() == nil {
			slog.Error("old sessions could not be removed", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}
