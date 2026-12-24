package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"musicx/internal/auth"
	"musicx/internal/config"
	"musicx/internal/media"
	"musicx/internal/server"
	"musicx/internal/store"
)

func main() {
	cfg := config.Load()
	level := slog.LevelInfo
	if strings.EqualFold(os.Getenv("MUSICX_LOG_LEVEL"), "debug") {
		level = slog.LevelDebug
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
	slog.SetDefault(logger)
	if err := run(cfg, logger); err != nil {
		logger.Error("server exited with error", "error", err)
		os.Exit(1)
	}
}

func bootstrapAdmin(ctx context.Context, st *store.Store, cfg config.Config, log *slog.Logger) error {
	n, err := st.CountUsers(ctx)
	if err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	password := cfg.AdminPassword
	if password == "" {
		log.Info("no users yet: open the web UI to complete first-run setup, or set MUSICX_ADMIN_PASSWORD")
		return nil
	}
	if err := auth.ValidatePassword(password); err != nil {
		log.Warn("MUSICX_ADMIN_PASSWORD ignored", "reason", err.Error())
		return nil
	}
	username := strings.TrimSpace(cfg.AdminUser)
	if username == "" {
		username = "admin"
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	if _, err := st.CreateUser(ctx, username, "管理员", hash, "admin"); err != nil {
		return err
	}
	log.Info("bootstrap admin created from environment", "username", username)
	return nil
}

func run(cfg config.Config, log *slog.Logger) error {
	if err := os.MkdirAll(cfg.DataDir, 0o755); err != nil {
		return err
	}
	st, err := store.Open(filepath.Join(cfg.DataDir, "music.db"))
	if err != nil {
		return err
	}
	defer st.Close()

	rootCtx := context.Background()
	if n, err := st.RecoverInterruptedScans(rootCtx); err != nil {
		log.Warn("recover interrupted scans failed", "error", err)
	} else if n > 0 {
		log.Warn("marked interrupted scan jobs as failed", "count", n)
	}
	if err := bootstrapAdmin(rootCtx, st, cfg, log); err != nil {
		return err
	}
	if cfg.AdminPassword != "" {
		// Avoid leaving the bootstrap secret in the process environment.
		_ = os.Unsetenv("MUSICX_ADMIN_PASSWORD")
	}

	if _, err := exec.LookPath(cfg.FFprobePath); err != nil {
		log.Warn("ffprobe not found: scanning audio files will fail until FFmpeg is installed", "ffprobe", cfg.FFprobePath)
	}
	if _, err := exec.LookPath(cfg.FFmpegPath); err != nil {
		log.Warn("ffmpeg not found: cover extraction and transcoding will be unavailable", "ffmpeg", cfg.FFmpegPath)
	}

	scanner := media.NewScanner(st, &media.Prober{FFprobePath: cfg.FFprobePath}, log)
	covers := media.NewCovers(cfg.FFmpegPath, cfg.DataDir)
	limiter := media.NewTranscodeLimiter(cfg.MaxTranscodes, cfg.MaxTranscodesPerUser)
	srv := server.New(cfg, st, scanner, covers, limiter, log)
	defer srv.Close()

	// Register the default library for the mounted media directory when it exists.
	scanOnStart := ""
	if info, err := os.Stat(cfg.MediaDir); err == nil && info.IsDir() {
		lib, err := st.EnsureLibrary(rootCtx, "默认音乐库", cfg.MediaDir)
		if err != nil {
			log.Warn("ensure default library failed", "error", err)
		} else if cfg.AutoScan {
			scanOnStart = lib.ID
		}
	}

	// Start the automatic scan scheduler (periodic + realtime library watchers).
	scheduler := media.NewScheduler(st, scanner, log)
	srv.SetLibraryChangeNotifier(scheduler.Notify)
	scheduler.Start()
	defer scheduler.Close()

	httpSrv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// Periodically remove expired sessions.
	cleanupStop := make(chan struct{})
	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-cleanupStop:
				return
			case <-ticker.C:
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				if err := st.DeleteExpiredSessions(ctx); err != nil {
					log.Warn("cleanup sessions failed", "error", err)
				}
				cancel()
			}
		}
	}()

	// Periodically enforce the transcode cache size cap and retention window.
	srv.CleanupTranscodeCache()
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-cleanupStop:
				return
			case <-ticker.C:
				srv.CleanupTranscodeCache()
			}
		}
	}()

	errCh := make(chan error, 1)
	go func() {
		log.Info("MusicX listening", "addr", cfg.Addr, "data_dir", cfg.DataDir, "web_dir", cfg.WebDir, "version", server.Version)
		errCh <- httpSrv.ListenAndServe()
	}()

	if scanOnStart != "" {
		go func() {
			time.Sleep(700 * time.Millisecond)
			if _, err := scanner.Start(scanOnStart); err != nil && !errors.Is(err, media.ErrScanRunning) {
				log.Warn("auto scan failed to start", "error", err)
			} else if err == nil {
				log.Info("auto scan started for default library")
			}
		}()
	}

	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	select {
	case <-sigCtx.Done():
		log.Info("shutting down")
	case err := <-errCh:
		close(cleanupStop)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
	close(cleanupStop)
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpSrv.Shutdown(shutdownCtx); err != nil {
		log.Warn("http shutdown forced", "error", err)
		_ = httpSrv.Close()
	}
	return nil
}
