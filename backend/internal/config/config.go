package config

import (
	"os"
	"strconv"
	"strings"
)

// Config holds runtime configuration, populated from environment variables.
type Config struct {
	Addr                  string
	DataDir               string
	WebDir                string
	MediaDir              string
	AdminUser             string
	AdminPassword         string
	AutoScan              bool
	MaxTranscodes         int
	MaxTranscodesPerUser  int
	SessionTTLDays        int
	FFmpegPath            string
	FFprobePath           string
	AllowOpenRegistration bool
}

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			return b
		}
	}
	return fallback
}

// Load reads configuration from MUSICX_* environment variables.
func Load() Config {
	return Config{
		Addr:                  env("MUSICX_ADDR", ":8080"),
		DataDir:               env("MUSICX_DATA_DIR", "./data"),
		WebDir:                env("MUSICX_WEB_DIR", "./web/dist"),
		MediaDir:              env("MUSICX_MEDIA_DIR", "./media"),
		AdminUser:             env("MUSICX_ADMIN_USER", "admin"),
		AdminPassword:         os.Getenv("MUSICX_ADMIN_PASSWORD"),
		AutoScan:              envBool("MUSICX_AUTO_SCAN", true),
		MaxTranscodes:         envInt("MUSICX_MAX_TRANSCODES", 2),
		MaxTranscodesPerUser:  envInt("MUSICX_MAX_TRANSCODES_PER_USER", 1),
		SessionTTLDays:        envInt("MUSICX_SESSION_TTL_DAYS", 30),
		FFmpegPath:            env("MUSICX_FFMPEG", "ffmpeg"),
		FFprobePath:           env("MUSICX_FFPROBE", "ffprobe"),
		AllowOpenRegistration: envBool("MUSICX_ALLOW_OPEN_REGISTRATION", false),
	}
}
