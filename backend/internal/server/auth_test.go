package server

import (
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"

	"musicx/internal/store"
)

func TestSetupLoginSessionLifecycle(t *testing.T) {
	env := newTestEnv(t, "", "", false)
	c := newClient(t, env)

	// Health check and initial auth status.
	data := c.mustStatus(http.StatusOK, "GET", "/health", nil)
	health := decodeBody[struct {
		Status  string `json:"status"`
		Version string `json:"version"`
	}](t, data)
	if health.Status != "ok" || health.Version == "" {
		t.Fatalf("unexpected health response: %+v", health)
	}
	data = c.mustStatus(http.StatusOK, "GET", "/auth/status", nil)
	status := decodeBody[struct {
		SetupRequired    bool `json:"setup_required"`
		RegistrationOpen bool `json:"registration_open"`
	}](t, data)
	if !status.SetupRequired || status.RegistrationOpen {
		t.Fatalf("fresh install status = %+v, want setup_required=true registration_open=false", status)
	}

	// Protected endpoints reject anonymous callers.
	c.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	c.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/tracks", nil)
	c.expectError(http.StatusUnauthorized, "unauthorized", "POST", "/tracks/some-id/progress", map[string]int{"position_ms": 1})

	// State-changing requests without the CSRF header are rejected before any handler runs.
	resp := c.request("POST", "/auth/setup", map[string]string{
		"username": "admin", "display_name": "Boss", "password": "admin12345",
	}, nil, false)
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden || errorCode(t, body) != "csrf" {
		t.Fatalf("setup without CSRF header: status=%d body=%s", resp.StatusCode, truncateForLog(string(body), 200))
	}
	// Arbitrary header values are not accepted either.
	resp = c.request("POST", "/auth/setup", map[string]string{"username": "admin"}, map[string]string{csrfHeader: "musicx"}, false)
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden || errorCode(t, body) != "csrf" {
		t.Fatalf("setup with wrong CSRF header value: status=%d body=%s", resp.StatusCode, truncateForLog(string(body), 200))
	}

	// Setup validation errors.
	c.expectError(http.StatusBadRequest, "invalid_username", "POST", "/auth/setup", map[string]string{
		"username": "a", "password": "admin12345",
	})
	c.expectError(http.StatusBadRequest, "invalid_username", "POST", "/auth/setup", map[string]string{
		"username": "has space", "password": "admin12345",
	})
	c.expectError(http.StatusBadRequest, "weak_password", "POST", "/auth/setup", map[string]string{
		"username": "admin", "password": "short",
	})
	c.expectError(http.StatusBadRequest, "invalid_username", "POST", "/auth/setup", map[string]string{})

	// First-run setup creates the admin and signs them in.
	admin := c.setup("admin", "admin12345")
	if admin.Role != "admin" || admin.Username != "admin" || admin.Disabled {
		t.Fatalf("unexpected admin after setup: %+v", admin)
	}
	me := c.me()
	if me.User.ID != admin.ID || me.User.Role != "admin" {
		t.Fatalf("/me after setup = %+v", me.User)
	}
	if len(me.Libraries) != 0 {
		t.Fatalf("/me libraries = %d, want 0 (no libraries configured in test env)", len(me.Libraries))
	}

	// Setup is closed once an admin exists; open registration is off by default.
	c.expectError(http.StatusConflict, "setup_completed", "POST", "/auth/setup", map[string]string{
		"username": "admin2", "password": "admin12345",
	})
	c.expectError(http.StatusForbidden, "registration_closed", "POST", "/auth/register", map[string]string{
		"username": "bob", "password": "bob1234567",
	})

	data = c.mustStatus(http.StatusOK, "GET", "/auth/status", nil)
	status = decodeBody[struct {
		SetupRequired    bool `json:"setup_required"`
		RegistrationOpen bool `json:"registration_open"`
	}](t, data)
	if status.SetupRequired || status.RegistrationOpen {
		t.Fatalf("status after setup = %+v, want setup_required=false registration_open=false", status)
	}

	// Profile updates.
	data = c.mustStatus(http.StatusOK, "PATCH", "/me", map[string]string{"display_name": "站长"})
	if updated := decodeBody[userEnvelope](t, data).User; updated.DisplayName != "站长" {
		t.Fatalf("display name after PATCH = %q", updated.DisplayName)
	}
	c.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/me", map[string]string{"display_name": "  "})
	c.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/me", map[string]string{})

	// Avatar accepts a bounded raster data URL, survives display-name updates, and can be reset.
	tinyAvatar := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte{137, 80, 78, 71, 13, 10, 26, 10})
	data = c.mustStatus(http.StatusOK, "PATCH", "/me", map[string]any{"avatar": tinyAvatar})
	if updated := decodeBody[userEnvelope](t, data).User; updated.Avatar != tinyAvatar || updated.DisplayName != "站长" {
		t.Fatalf("avatar after PATCH = %q, display_name = %q", updated.Avatar, updated.DisplayName)
	}
	data = c.mustStatus(http.StatusOK, "PATCH", "/me", map[string]string{"display_name": "站长"})
	if updated := decodeBody[userEnvelope](t, data).User; updated.Avatar != tinyAvatar {
		t.Fatalf("display-name PATCH should preserve avatar, got %q", updated.Avatar)
	}
	if me := c.me(); me.User.Avatar != tinyAvatar {
		t.Fatalf("/me avatar = %q, want stored avatar", me.User.Avatar)
	}
	c.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/me", map[string]string{"avatar": "not-a-data-url"})
	c.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/me", map[string]string{
		"avatar": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
	})
	c.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/me", map[string]string{
		"avatar": "data:image/png;base64," + base64.StdEncoding.EncodeToString(make([]byte, maxAvatarBytes+1)),
	})
	data = c.mustStatus(http.StatusOK, "PATCH", "/me", map[string]string{"avatar": ""})
	if updated := decodeBody[userEnvelope](t, data).User; updated.Avatar != "" {
		t.Fatalf("avatar reset failed: %q", updated.Avatar)
	}

	// Password change keeps the current session, invalidates other sessions.
	second := newClient(t, env)
	second.login("admin", "admin12345")
	second.me()
	c.expectError(http.StatusBadRequest, "invalid_password", "POST", "/me/password", map[string]string{
		"current_password": "wrong-password", "new_password": "newadmin12345",
	})
	c.expectError(http.StatusBadRequest, "weak_password", "POST", "/me/password", map[string]string{
		"current_password": "admin12345", "new_password": "short",
	})
	c.mustStatus(http.StatusNoContent, "POST", "/me/password", map[string]string{
		"current_password": "admin12345", "new_password": "newadmin12345",
	})
	c.me() // current session still valid
	second.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	second.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
		"username": "admin", "password": "admin12345",
	})
	second.login("admin", "newadmin12345")

	// Logout requires CSRF and invalidates the session cookie.
	resp = c.request("POST", "/auth/logout", nil, nil, false)
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden || errorCode(t, body) != "csrf" {
		t.Fatalf("logout without CSRF header: status=%d", resp.StatusCode)
	}
	c.mustStatus(http.StatusNoContent, "POST", "/auth/logout", nil)
	c.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)

	// Wrong credentials and login enumeration resistance.
	c.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
		"username": "admin", "password": "nope-nope",
	})
	c.expectError(http.StatusBadRequest, "bad_request", "POST", "/auth/login", map[string]string{
		"username": "", "password": "",
	})
	c.login("admin", "newadmin12345")

	// Login throttling: 8 failures block the IP+username key for a while.
	for i := 0; i < loginMaxFails; i++ {
		c.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
			"username": "ghost", "password": "whatever123",
		})
	}
	c.expectError(http.StatusTooManyRequests, "too_many_attempts", "POST", "/auth/login", map[string]string{
		"username": "ghost", "password": "whatever123",
	})
	// A different username from the same IP is unaffected.
	c.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
		"username": "other", "password": "whatever123",
	})

	// Unknown API routes and methods return the JSON envelope.
	c.expectError(http.StatusNotFound, "not_found", "GET", "/does-not-exist", nil)
	c.expectError(http.StatusMethodNotAllowed, "method_not_allowed", "DELETE", "/health", nil)
}

func TestSPAAndSecurityHeaders(t *testing.T) {
	env := newTestEnv(t, "", "", false)
	httpClient := &http.Client{}

	for _, path := range []string{"/", "/songs", "/albums/abc", "/admin/users"} {
		resp, err := httpClient.Get(env.root + path)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("GET %s: status = %d", path, resp.StatusCode)
		}
		if !strings.Contains(string(body), "SPA-INDEX-MUSICX") {
			t.Fatalf("GET %s: expected SPA index fallback, got %q", path, truncateForLog(string(body), 120))
		}
		if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
			t.Fatalf("GET %s: Content-Type = %q", path, ct)
		}
		if resp.Header.Get("X-Content-Type-Options") != "nosniff" || resp.Header.Get("X-Frame-Options") != "DENY" {
			t.Fatalf("GET %s: missing security headers: %v", path, resp.Header)
		}
		if !strings.Contains(resp.Header.Get("Content-Security-Policy"), "default-src 'self'") {
			t.Fatalf("GET %s: missing CSP header", path)
		}
		if resp.Header.Get("Cache-Control") != "no-cache" {
			t.Fatalf("GET %s: Cache-Control = %q, want no-cache", path, resp.Header.Get("Cache-Control"))
		}
	}

	// Hashed build assets are cached immutably.
	resp, err := httpClient.Get(env.root + "/assets/app-abc123.js")
	if err != nil {
		t.Fatalf("GET asset: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(body), "musicx") {
		t.Fatalf("GET asset: status=%d body=%q", resp.StatusCode, truncateForLog(string(body), 80))
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "public, max-age=31536000, immutable" {
		t.Fatalf("asset Cache-Control = %q", cc)
	}

	// Traversal attempts must not escape the web root.
	for _, path := range []string{"/../data/music.db", "/assets/../../data/music.db", "/%2e%2e/data/music.db"} {
		req, _ := http.NewRequest("GET", env.root+path, nil)
		resp, err := httpClient.Do(req)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if strings.Contains(string(body), "SQLite format 3") {
			t.Fatalf("path traversal leaked the database for %s", path)
		}
	}

	// API 404 stays JSON (never the SPA).
	resp, err = httpClient.Get(env.root + "/api/v1/nope")
	if err != nil {
		t.Fatalf("GET api 404: %v", err)
	}
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound || !strings.HasPrefix(resp.Header.Get("Content-Type"), "application/json") {
		t.Fatalf("API 404: status=%d content-type=%q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	if code := errorCode(t, body); code != "not_found" {
		t.Fatalf("API 404 code = %q", code)
	}
}

func TestOpenRegistration(t *testing.T) {
	env := newTestEnv(t, "", "", true)
	admin := newClient(t, env)
	admin.setup("admin", "admin12345")

	data := admin.mustStatus(http.StatusOK, "GET", "/auth/status", nil)
	status := decodeBody[struct {
		SetupRequired    bool `json:"setup_required"`
		RegistrationOpen bool `json:"registration_open"`
	}](t, data)
	if status.SetupRequired || !status.RegistrationOpen {
		t.Fatalf("status = %+v, want setup_required=false registration_open=true", status)
	}

	bob := newClient(t, env)
	bob.expectError(http.StatusBadRequest, "weak_password", "POST", "/auth/register", map[string]string{
		"username": "bob", "password": "short",
	})
	bob.expectError(http.StatusBadRequest, "invalid_username", "POST", "/auth/register", map[string]string{
		"username": "b", "password": "bob1234567",
	})
	reg := bob.mustStatus(http.StatusCreated, "POST", "/auth/register", map[string]string{
		"username": "bob", "display_name": "Bob", "password": "bob1234567",
	})
	user := decodeBody[userEnvelope](t, reg).User
	if user.Role != "user" || user.Username != "bob" {
		t.Fatalf("registered user = %+v", user)
	}
	if me := bob.me(); me.User.ID != user.ID {
		t.Fatalf("register should sign the new user in, got %+v", me.User)
	}
	// Self-registered users get no library grants and no admin rights.
	if page := bob.listTracks(""); page.Total != 0 || len(page.Items) != 0 {
		t.Fatalf("new user should see no tracks, got total=%d", page.Total)
	}
	bob.expectError(http.StatusForbidden, "forbidden", "GET", "/admin/users", nil)
	bob.expectError(http.StatusForbidden, "forbidden", "POST", "/admin/libraries", map[string]string{
		"name": "x", "root_path": "/tmp",
	})

	admin.expectError(http.StatusConflict, "username_taken", "POST", "/auth/register", map[string]string{
		"username": "bob", "password": "bob1234567",
	})
	// Username uniqueness is case-insensitive (login lookup uses NOCASE).
	admin.expectError(http.StatusConflict, "username_taken", "POST", "/admin/users", map[string]string{
		"username": "BOB", "password": "bob1234567", "role": "user",
	})

	// Register can be disabled again by config; already-registered users still work.
	env2 := newTestEnv(t, "", "", false)
	admin2 := newClient(t, env2)
	admin2.setup("admin", "admin12345")
	admin2.expectError(http.StatusForbidden, "registration_closed", "POST", "/auth/register", map[string]string{
		"username": "eve", "password": "eve1234567",
	})
}

func TestAdminProtectionAndSessionInvalidation(t *testing.T) {
	env := newTestEnv(t, "", "", false)
	admin := newClient(t, env)
	root := admin.setup("admin", "admin12345")

	// The only admin cannot demote or disable themselves.
	admin.expectError(http.StatusConflict, "last_admin", "PATCH", "/admin/users/"+root.ID, map[string]any{"role": "user"})
	admin.expectError(http.StatusConflict, "last_admin", "PATCH", "/admin/users/"+root.ID, map[string]any{"disabled": true})
	if me := admin.me(); me.User.Role != "admin" || me.User.Disabled {
		t.Fatalf("last admin should be unchanged, got %+v", me.User)
	}

	// Create a second admin and sign them in.
	bob := createUser(t, admin, "bob", "Bob", "bob1234567", "admin", nil)
	if bob.Role != "admin" {
		t.Fatalf("bob role = %q", bob.Role)
	}
	bobClient := newClient(t, env)
	bobClient.login("bob", "bob1234567")
	bobClient.mustStatus(http.StatusOK, "GET", "/admin/users", nil)

	// Demoting the second admin succeeds and invalidates all of their sessions immediately.
	data := admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"role": "user"})
	if updated := decodeBody[store.User](t, data); updated.Role != "user" {
		t.Fatalf("bob role after demote = %q", updated.Role)
	}
	bobClient.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	bobClient.login("bob", "bob1234567")
	bobClient.expectError(http.StatusForbidden, "forbidden", "GET", "/admin/users", nil)
	bobClient.expectError(http.StatusForbidden, "forbidden", "GET", "/admin/libraries", nil)
	bobClient.expectError(http.StatusForbidden, "forbidden", "POST", "/admin/backups", nil)
	bobClient.expectError(http.StatusForbidden, "forbidden", "PATCH", "/admin/users/"+root.ID, map[string]any{"display_name": "Hacked"})
	bobClient.mustStatus(http.StatusOK, "GET", "/me", nil)

	// With bob no longer an admin, the remaining admin is protected again.
	admin.expectError(http.StatusConflict, "last_admin", "PATCH", "/admin/users/"+root.ID, map[string]any{"role": "user"})
	admin.expectError(http.StatusConflict, "last_admin", "PATCH", "/admin/users/"+root.ID, map[string]any{"disabled": true})

	// Disabling a user blocks login and kills existing sessions.
	data = admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"disabled": true})
	if updated := decodeBody[store.User](t, data); !updated.Disabled {
		t.Fatalf("bob should be disabled")
	}
	bobClient.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	bobClient.expectError(http.StatusForbidden, "account_disabled", "POST", "/auth/login", map[string]string{
		"username": "bob", "password": "bob1234567",
	})

	// Re-enabling restores access; an admin password reset signs the user out everywhere.
	admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"disabled": false})
	bobClient.login("bob", "bob1234567")
	bobClient.mustStatus(http.StatusOK, "GET", "/me", nil)
	admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"password": "newbob12345"})
	bobClient.expectError(http.StatusUnauthorized, "unauthorized", "GET", "/me", nil)
	bobClient.expectError(http.StatusUnauthorized, "invalid_credentials", "POST", "/auth/login", map[string]string{
		"username": "bob", "password": "bob1234567",
	})
	bobClient.login("bob", "newbob12345")
	bobClient.mustStatus(http.StatusOK, "GET", "/me", nil)

	// Validation and not-found handling for admin user endpoints.
	admin.expectError(http.StatusBadRequest, "invalid_role", "PATCH", "/admin/users/"+bob.ID, map[string]any{"role": "owner"})
	admin.expectError(http.StatusBadRequest, "weak_password", "PATCH", "/admin/users/"+bob.ID, map[string]any{"password": "123"})
	admin.expectError(http.StatusBadRequest, "invalid_input", "PATCH", "/admin/users/"+bob.ID, map[string]any{"display_name": "  "})
	admin.expectError(http.StatusNotFound, "not_found", "PATCH", "/admin/users/no-such-user", map[string]any{"display_name": "X"})
	admin.expectError(http.StatusBadRequest, "invalid_username", "POST", "/admin/users", map[string]any{
		"username": "x", "password": "bob1234567", "role": "user",
	})
	admin.expectError(http.StatusBadRequest, "invalid_role", "POST", "/admin/users", map[string]any{
		"username": "carol", "password": "carol12345", "role": "owner",
	})
	admin.expectError(http.StatusBadRequest, "weak_password", "POST", "/admin/users", map[string]any{
		"username": "carol", "password": "123", "role": "user",
	})
	admin.expectError(http.StatusBadRequest, "bad_request", "PATCH", "/admin/users/"+bob.ID, map[string]any{"avatar": "not-a-data-url"})
	admin.expectError(http.StatusBadRequest, "bad_request", "POST", "/admin/users", map[string]any{
		"username": "carol", "password": "carol12345", "role": "user", "avatar": "not-a-data-url",
	})

	// Admins can set and reset avatars for new and existing users.
	managedAvatar := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte{137, 80, 78, 71, 13, 10, 26, 10})
	data = admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"avatar": managedAvatar})
	if updated := decodeBody[store.User](t, data); updated.Avatar != managedAvatar {
		t.Fatalf("bob avatar after admin update = %q", updated.Avatar)
	}
	data = admin.mustStatus(http.StatusCreated, "POST", "/admin/users", map[string]any{
		"username": "carol", "display_name": "Carol", "password": "carol12345", "role": "user", "avatar": managedAvatar,
	})
	carol := decodeBody[store.User](t, data)
	if carol.Avatar != managedAvatar {
		t.Fatalf("carol avatar after admin create = %q", carol.Avatar)
	}
	data = admin.mustStatus(http.StatusOK, "PATCH", "/admin/users/"+bob.ID, map[string]any{"avatar": ""})
	if updated := decodeBody[store.User](t, data); updated.Avatar != "" {
		t.Fatalf("bob avatar after reset = %q", updated.Avatar)
	}

	data = admin.mustStatus(http.StatusOK, "GET", "/admin/users", nil)
	users := decodeBody[apiList[store.User]](t, data).Items
	if len(users) != 3 {
		t.Fatalf("admin users = %d, want 3", len(users))
	}
	for _, u := range users {
		if u.PasswordHash != "" {
			t.Fatalf("password hash leaked in /admin/users for %s", u.Username)
		}
		if len(u.LibraryIDs) != 0 {
			t.Fatalf("library_ids should be empty for %s, got %v", u.Username, u.LibraryIDs)
		}
	}
}
