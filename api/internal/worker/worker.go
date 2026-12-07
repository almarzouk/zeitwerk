// Package worker runs the periodic background tasks: closing forgotten entries,
// daily recalculation, reminders, leave expiry, cleanup and the nightly demo reset.
package worker

import (
	"context"
	"log/slog"
	"time"

	"github.com/almarzouk/zeitwerk/api/internal/service"
	"github.com/almarzouk/zeitwerk/api/internal/types"
)

// Worker schedules maintenance tasks. Each daily task runs once per Berlin calendar day.
type Worker struct {
	S         *service.Service
	DemoReset func(ctx context.Context) error // nil disables the reset
	ResetHour int                             // Berlin hour of the demo reset, -1 disables
	Tick      time.Duration

	lastRun map[string]string
}

// task is a daily job that runs at or after its hour.
type task struct {
	name string
	hour int
	when func(d time.Time) bool
	run  func(ctx context.Context) error
}

func (w *Worker) tasks() []task {
	s := w.S
	ts := []task{
		{name: "recompute", hour: 1, run: func(ctx context.Context) error {
			return s.RecomputeDay(ctx, types.DateOf(s.Now()).AddDays(-1))
		}},
		{name: "cleanup", hour: 2, run: s.Cleanup},
		{name: "carry_over_expiry", hour: 1, run: func(ctx context.Context) error {
			n, err := s.ExpireCarryOver(ctx)
			if n > 0 {
				slog.Info("carry-over expired", "entitlements", n)
			}
			return err
		}},
		{name: "carry_over_reminder", hour: 8, when: func(d time.Time) bool { return d.Month() == time.March && (d.Day() == 1 || d.Day() == 15) },
			run: s.RemindCarryOver},
		{name: "closing_reminder", hour: 8, when: func(d time.Time) bool { return d.Day() == 3 }, run: s.RemindMonthClosing},
	}
	if w.DemoReset != nil && w.ResetHour >= 0 {
		ts = append(ts, task{name: "demo_reset", hour: w.ResetHour, run: w.DemoReset})
	}
	return ts
}

// Run blocks until ctx is cancelled.
func (w *Worker) Run(ctx context.Context) {
	if w.Tick == 0 {
		w.Tick = time.Minute
	}
	w.lastRun = map[string]string{}
	// Daily tasks do not run on startup for hours already past, except recompute
	// and cleanup which are cheap and idempotent.
	now := w.S.Now().In(types.Berlin)
	for _, t := range w.tasks() {
		if t.name == "demo_reset" || t.name == "carry_over_reminder" || t.name == "closing_reminder" {
			w.lastRun[t.name] = now.Format(time.DateOnly)
		}
	}
	tick := time.NewTicker(w.Tick)
	defer tick.Stop()
	autoClose := time.NewTicker(15 * time.Minute)
	defer autoClose.Stop()
	w.autoClose(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-autoClose.C:
			w.autoClose(ctx)
		case <-tick.C:
			w.runDue(ctx)
		}
	}
}

func (w *Worker) autoClose(ctx context.Context) {
	n, err := w.S.AutoCloseOpenEntries(ctx)
	if err != nil {
		slog.ErrorContext(ctx, "auto close failed", "err", err)
	} else if n > 0 {
		slog.Info("auto-closed entries", "count", n)
	}
}

func (w *Worker) runDue(ctx context.Context) {
	now := w.S.Now().In(types.Berlin)
	day := now.Format(time.DateOnly)
	for _, t := range w.tasks() {
		if w.lastRun[t.name] == day || now.Hour() < t.hour || (t.when != nil && !t.when(now)) {
			continue
		}
		w.lastRun[t.name] = day
		start := time.Now()
		if err := t.run(ctx); err != nil {
			slog.ErrorContext(ctx, "task failed", "task", t.name, "err", err)
			continue
		}
		slog.Info("task done", "task", t.name, "duration_ms", time.Since(start).Milliseconds())
	}
}
