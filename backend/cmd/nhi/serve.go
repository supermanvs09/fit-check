package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/deepalgorithms/nhi/internal/api"
	"github.com/deepalgorithms/nhi/internal/authn"
	"github.com/deepalgorithms/nhi/internal/config"
	"github.com/deepalgorithms/nhi/internal/store"
	"github.com/deepalgorithms/nhi/internal/worker"
)

// serve runs the API and, unless NHI_RUN_WORKER is off, the worker, until the
// process is asked to stop.
func serve(ctx context.Context, cfg *config.Config, db *store.DB) error {
	if err := cfg.CheckServe(); err != nil {
		return err
	}
	auth, err := authn.New(cfg, db)
	if err != nil {
		return err
	}
	if list, err := db.Tenants(ctx); err == nil {
		if _, waiting, err := db.Prepared(ctx, list); err == nil {
			for _, t := range waiting {
				slog.Warn("this workspace cannot be opened yet: run once  nhi migrate -workspace "+t.Slug, "workspace", t.Slug, "schema", t.Schema.String())
			}
		}
	} else if store.MissingTable(err) {
		slog.Warn("the database is empty: run once  nhi migrate")
	}
	a, w := api.New(cfg, db, auth), worker.New(cfg, db)
	a.Rescore, a.Wake, w.Changed = w.Rescore, w.Wake, a.Changed
	var wg sync.WaitGroup
	wg.Add(1)
	go func() { // sessions that ended long ago
		defer wg.Done()
		auth.Clean(ctx)
	}()
	if cfg.RunWorker {
		wg.Add(2)
		go func() { defer wg.Done(); w.Run(ctx) }()
		go func() { defer wg.Done(); w.Fixes(ctx) }()
	}
	srv := &http.Server{Addr: cfg.Addr, Handler: a.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 32 << 10}
	stopped := make(chan error, 1)
	go func() { stopped <- srv.ListenAndServe() }()
	slog.Info("listening", "addr", cfg.Addr, "worker", cfg.RunWorker)
	select {
	case err = <-stopped:
	case <-ctx.Done():
		quit, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err = srv.Shutdown(quit)
	}
	if errors.Is(err, http.ErrServerClosed) {
		err = nil
	}
	if ctx.Err() != nil {
		wg.Wait()
	}
	return err
}
