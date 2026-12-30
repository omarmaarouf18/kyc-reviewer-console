package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/omarmaarouf18/kyc-reviewer-console/internal/gate"
	"github.com/omarmaarouf18/kyc-reviewer-console/internal/proxy"
)

const testInternalToken = "internal-test"

func validGateCookie() *http.Cookie {
	g := gate.New(testInternalToken)
	rec := httptest.NewRecorder()
	g.Open(rec)
	return rec.Result().Cookies()[0]
}

func testHandler(t *testing.T, upstream http.HandlerFunc) http.Handler {
	t.Helper()
	srv := httptest.NewServer(upstream)
	t.Cleanup(srv.Close)
	// Every service (auth, user, chat, notification, gateway) points at the
	// same stub so a route's upstream path can be asserted.
	p := proxy.NewWithAllServices(testInternalToken, srv.URL, srv.URL, srv.URL, srv.URL, srv.URL, srv.Client())
	return newHandler(p, "../../web")
}

func serve(h http.Handler, method, target string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, nil)
	req.AddCookie(validGateCookie())
	req.Header.Set("X-Reviewer-Token", "rev-test")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSecurityHeaders_EveryResponse(t *testing.T) {
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[]`))
	})

	for _, target := range []string{"/", "/js/boot.js", "/js/pages/kyc.js", "/js/pages/overview.js", "/style.css", "/healthz", "/api/overview", "/api/queue", "/api/nope", "/missing.js"} {
		rec := serve(h, http.MethodGet, target)
		hdr := rec.Header()
		csp := hdr.Get("Content-Security-Policy")
		for _, directive := range []string{
			"default-src 'self'",
			"script-src 'self'",
			"style-src 'self'",
			"font-src 'self'",
			"img-src 'self' blob: data:",
			"connect-src 'self' wss://example.com",
			"frame-ancestors 'none'",
			"base-uri 'none'",
			"form-action 'self'",
		} {
			if !strings.Contains(csp, directive) {
				t.Errorf("%s: CSP %q missing %q", target, csp, directive)
			}
		}
		if strings.Contains(csp, "unsafe-inline") || strings.Contains(csp, "unsafe-eval") {
			t.Errorf("%s: CSP must not allow inline/eval: %q", target, csp)
		}
		want := map[string]string{
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy":        "no-referrer",
			"Permissions-Policy":     "camera=(), microphone=(), geolocation=()",
		}
		for k, v := range want {
			if got := hdr.Get(k); got != v {
				t.Errorf("%s: %s = %q, want %q", target, k, got, v)
			}
		}
		noStore := strings.HasPrefix(target, "/api/") || target == "/" || target == "/login"
		if got := hdr.Get("Cache-Control"); noStore && got != "no-store" {
			t.Errorf("%s: Cache-Control = %q, want no-store", target, got)
		} else if !noStore && got == "no-store" {
			t.Errorf("%s: static asset should stay cacheable, got no-store", target)
		}
	}
}

func TestContentSecurityPolicy_WebSocketOrigin(t *testing.T) {
	plain := httptest.NewRequest(http.MethodGet, "http://localhost:8090/", nil)
	if csp := contentSecurityPolicy(plain); !strings.Contains(csp, "connect-src 'self' wss://localhost:8090 ws://localhost:8090;") {
		t.Errorf("plain-http CSP should allow same-host ws/wss: %q", csp)
	}

	behindTLS := httptest.NewRequest(http.MethodGet, "http://kyc.example/", nil)
	behindTLS.Header.Set("X-Forwarded-Proto", "https")
	if csp := contentSecurityPolicy(behindTLS); !strings.Contains(csp, "connect-src 'self' wss://kyc.example;") {
		t.Errorf("TLS CSP should allow only wss: %q", csp)
	}

	evil := httptest.NewRequest(http.MethodGet, "http://x/", nil)
	evil.Host = "evil.example; script-src *"
	if csp := contentSecurityPolicy(evil); !strings.Contains(csp, "connect-src 'self';") || strings.Contains(csp, "evil") {
		t.Errorf("invalid Host must not be echoed into CSP: %q", csp)
	}
}

func TestStatic_OnlyUIAssetsServed(t *testing.T) {
	h := testHandler(t, func(http.ResponseWriter, *http.Request) {})
	for target, want := range map[string]int{
		"/": http.StatusOK,
		// http.ServeFile canonicalises /index.html to ./ with a redirect.
		"/index.html":                            http.StatusMovedPermanently,
		"/style.css":                             http.StatusOK,
		"/js/boot.js":                            http.StatusOK,
		"/js/app.js":                             http.StatusOK,
		"/js/pages/kyc.js":                       http.StatusOK,
		"/js/pages/overview.js":                  http.StatusOK,
		"/js/pages/jobs.js":                      http.StatusOK,
		"/js/pages/services.js":                  http.StatusOK,
		"/js/pages/notifications.js":             http.StatusOK,
		"/js/core/cod-banner.js":                 http.StatusOK,
		"/fonts/IBMPlexSansArabic-Regular.woff2": http.StatusOK,
		"/fonts/IBMPlexSansArabic-Bold.woff2":    http.StatusOK,
		// The OFL license and any other file under web/fonts/ stay unserved.
		"/fonts/IBMPlexSansArabic-OFL.txt":     http.StatusNotFound,
		"/fonts/IBMPlexSansArabic-Regular.ttf": http.StatusNotFound,
		"/fonts/nope.woff2":                    http.StatusNotFound,
		"/js/package.json":                     http.StatusNotFound,
		"/app.js":                              http.StatusNotFound,
		"/legacy.js":                           http.StatusNotFound,
		"/app_test.js":                         http.StatusNotFound,
		"/testdom.js":                          http.StatusNotFound,
		"/xss_test.js":                         http.StatusNotFound,
		"/go.mod":                              http.StatusNotFound,
		"/.git/HEAD":                           http.StatusNotFound,
		"/web/index.html":                      http.StatusNotFound,
	} {
		if got := serve(h, http.MethodGet, target).Code; got != want {
			t.Errorf("GET %s = %d, want %d", target, got, want)
		}
	}
	if got := serve(h, http.MethodPost, "/").Code; got != http.StatusMethodNotAllowed {
		t.Errorf("POST / = %d, want 405", got)
	}
	if ct := serve(h, http.MethodGet, "/js/boot.js").Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/javascript") {
		t.Errorf("boot.js Content-Type = %q (nosniff needs a JS type)", ct)
	}
}

func TestSecurityHeaders_DocumentStreamKeepsUpstreamType(t *testing.T) {
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write([]byte("%PDF-1.4"))
	})
	for _, target := range []string{"/api/documents/view?token=abc", "/api/chat/attachments/view?token=abc"} {
		rec := serve(h, http.MethodGet, target)
		if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/pdf" || rec.Body.String() != "%PDF-1.4" {
			t.Errorf("%s: got %d %q %q", target, rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
		}
		if rec.Header().Get("Cache-Control") != "no-store" || rec.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Errorf("%s: missing no-store/nosniff on document stream", target)
		}
	}
}

func TestRoutes_JobPathParamsReachUpstream(t *testing.T) {
	var gotPath string
	var gotMethod string
	h := testHandler(t, func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotMethod = r.Method
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})

	if got := serve(h, http.MethodGet, "/api/jobs/job-98712").Code; got != http.StatusOK {
		t.Errorf("GET /api/jobs/{id} = %d, want 200", got)
	}
	if gotPath != "/admin/jobs/job-98712" {
		t.Errorf("upstream path = %q, want /admin/jobs/job-98712", gotPath)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/jobs/job-98712/cancel", strings.NewReader(`{"reason":"duplicate order"}`))
	req.AddCookie(validGateCookie())
	req.Header.Set("X-Reviewer-Token", "rev-test")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("POST /api/jobs/{id}/cancel = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	if gotPath != "/admin/jobs/job-98712/cancel" {
		t.Errorf("upstream path = %q, want /admin/jobs/job-98712/cancel", gotPath)
	}
	if gotMethod != http.MethodPost {
		t.Errorf("upstream method = %q, want POST", gotMethod)
	}
}

func TestRoutes_AuditAndVersionReachTheirServices(t *testing.T) {
	var gotPath string
	var gotMethod string
	h := testHandler(t, func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotMethod = r.Method
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})

	if got := serve(h, http.MethodGet, "/api/audit?action=job.cancel").Code; got != http.StatusOK {
		t.Errorf("GET /api/audit = %d, want 200", got)
	}
	if gotPath != "/admin/audit" {
		t.Errorf("upstream path = %q, want /admin/audit", gotPath)
	}

	if got := serve(h, http.MethodGet, "/api/version").Code; got != http.StatusOK {
		t.Errorf("GET /api/version = %d, want 200", got)
	}
	if gotPath != "/admin/version" {
		t.Errorf("upstream path = %q, want /admin/version", gotPath)
	}

	req := httptest.NewRequest(http.MethodPut, "/api/version", strings.NewReader(`{"reason":"security patch","latest_version":"1.5.2"}`))
	req.AddCookie(validGateCookie())
	req.Header.Set("X-Reviewer-Token", "rev-test")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("PUT /api/version = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	if gotMethod != http.MethodPut {
		t.Errorf("upstream method = %q, want PUT", gotMethod)
	}
}

func TestRoutes_NotificationEndpointsReachTheirUpstreams(t *testing.T) {
	var gotPath string
	var gotMethod string
	h := testHandler(t, func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotMethod = r.Method
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})

	body := `{"reason":"Emergency maintenance","audience":{"kind":"role","role":"customers"},"title":{"en":"Maintenance","ar":"صيانة"},"body":{"en":"Tonight","ar":"الليلة"}}`
	req := httptest.NewRequest(http.MethodPost, "/api/notifications/send", strings.NewReader(body))
	req.AddCookie(validGateCookie())
	req.Header.Set("X-Reviewer-Token", "rev-test")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("POST /api/notifications/send = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	if gotPath != "/admin/notifications/send" {
		t.Errorf("upstream path = %q, want /admin/notifications/send", gotPath)
	}
	if gotMethod != http.MethodPost {
		t.Errorf("upstream method = %q, want POST", gotMethod)
	}

	if got := serve(h, http.MethodGet, "/api/notifications/sends?page=1&limit=20").Code; got != http.StatusOK {
		t.Errorf("GET /api/notifications/sends = %d, want 200", got)
	}
	if gotPath != "/admin/notifications/sends" {
		t.Errorf("upstream path = %q, want /admin/notifications/sends", gotPath)
	}

	if got := serve(h, http.MethodGet, "/api/notifications/sends/send-1").Code; got != http.StatusOK {
		t.Errorf("GET /api/notifications/sends/{id} = %d, want 200", got)
	}
	if gotPath != "/admin/notifications/sends/send-1" {
		t.Errorf("upstream path = %q, want /admin/notifications/sends/send-1", gotPath)
	}
}

// TestStatic_EveryImportedModuleIsServed walks the ES module graph under
// web/js and asserts that every imported file is in the static allow-list.
// A missing entry breaks the whole module graph in the browser (the console
// then boots nothing), so the check is part of the route tests.
func TestStatic_EveryImportedModuleIsServed(t *testing.T) {
	webDir := "../../web"
	importRe := regexp.MustCompile(`from\s+'(\.{1,2}/[^']+)'`)

	seen := map[string]bool{}
	var walk func(dir string)
	walk = func(dir string) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			t.Fatalf("cannot read %s: %v", dir, err)
		}
		for _, entry := range entries {
			if entry.IsDir() {
				walk(filepath.Join(dir, entry.Name()))
				continue
			}
			if !strings.HasSuffix(entry.Name(), ".js") {
				continue
			}
			file := filepath.Join(dir, entry.Name())
			if seen[file] {
				continue
			}
			seen[file] = true

			content, err := os.ReadFile(file)
			if err != nil {
				t.Fatalf("cannot read %s: %v", file, err)
			}
			for _, match := range importRe.FindAllStringSubmatch(string(content), -1) {
				imported := filepath.Clean(filepath.Join(filepath.Dir(file), match[1]))
				rel, err := filepath.Rel(webDir, imported)
				if err != nil {
					t.Fatalf("cannot resolve %s: %v", match[1], err)
				}
				rel = filepath.ToSlash(rel)
				if _, ok := staticFiles["/"+rel]; !ok {
					t.Errorf("%s imports %s, which is not in the static allow-list", file, rel)
					continue
				}
				if _, err := os.Stat(filepath.Join(webDir, rel)); err != nil {
					t.Errorf("%s is in the allow-list but missing on disk", rel)
				}
			}
		}
	}
	walk(filepath.Join(webDir, "js"))

	// The browser entry and every module it reaches must exist.
	for target := range staticFiles {
		if !strings.HasSuffix(target, ".js") {
			continue
		}
		if _, err := os.Stat(filepath.Join(webDir, strings.TrimPrefix(target, "/"))); err != nil {
			t.Errorf("%s is in the allow-list but missing on disk", target)
		}
	}
}

func TestRoutes_MethodAllowList(t *testing.T) {
	upstreamCalls := 0
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		upstreamCalls++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})
	all := []string{http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions, "TRACE"}
	for _, rt := range apiRoutes(nil) {
		for _, m := range all {
			if slices.Contains(rt.methods, m) {
				continue
			}
			rec := serve(h, m, rt.path)
			if rec.Code != http.StatusMethodNotAllowed {
				t.Errorf("%s %s = %d, want 405", m, rt.path, rec.Code)
			}
			if got, want := rec.Header().Get("Allow"), strings.Join(rt.methods, ", "); got != want {
				t.Errorf("%s %s Allow = %q, want %q", m, rt.path, got, want)
			}
		}
	}
	if upstreamCalls != 0 {
		t.Errorf("disallowed methods reached upstream %d times", upstreamCalls)
	}
	if got := serve(h, http.MethodPost, "/healthz").Code; got != http.StatusMethodNotAllowed {
		t.Errorf("POST /healthz = %d, want 405", got)
	}
}

func TestRoutes_AdminPayoutAliasesRemoved(t *testing.T) {
	upstreamCalls := 0
	h := testHandler(t, func(http.ResponseWriter, *http.Request) { upstreamCalls++ })
	for _, m := range []string{http.MethodGet, http.MethodPost} {
		for _, path := range []string{"/admin/payouts", "/admin/payouts/reject"} {
			if got := serve(h, m, path).Code; got != http.StatusNotFound && got != http.StatusMethodNotAllowed {
				t.Errorf("%s %s = %d, want 404/405", m, path, got)
			}
		}
	}
	if upstreamCalls != 0 {
		t.Errorf("removed aliases reached upstream %d times", upstreamCalls)
	}
}

func TestStatic_RevalidateAndETag(t *testing.T) {
	h := testHandler(t, func(http.ResponseWriter, *http.Request) {})
	etagRe := regexp.MustCompile(`^"[0-9a-f]{16}"$`)

	for target := range staticFiles {
		// "/" and "/login" serve different pages by session state, so they are
		// never cached or revalidated via ETag/304.
		if target == "/" || target == "/login" {
			rec := serve(h, http.MethodGet, target)
			if rec.Code != http.StatusOK {
				t.Errorf("GET %s = %d, want 200", target, rec.Code)
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Errorf("GET %s Cache-Control = %q, want no-store", target, got)
			}
			if etag := rec.Header().Get("ETag"); etag != "" {
				t.Errorf("GET %s ETag = %q, want empty", target, etag)
			}
			continue
		}

		// http.ServeFile canonicalises /index.html to ./ with a redirect.
		if target == "/index.html" {
			rec := serve(h, http.MethodGet, target)
			if rec.Code != http.StatusMovedPermanently {
				t.Errorf("GET %s = %d, want 301", target, rec.Code)
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
				t.Errorf("GET %s Cache-Control = %q, want no-cache", target, got)
			}
			if etag := rec.Header().Get("ETag"); !etagRe.MatchString(etag) {
				t.Errorf("GET %s ETag = %q, want quoted 16-hex hash", target, etag)
			}
			continue
		}

		// Initial GET should return 200 with Cache-Control: no-cache and quoted ETag.
		rec := serve(h, http.MethodGet, target)
		if rec.Code != http.StatusOK {
			t.Errorf("GET %s = %d, want 200", target, rec.Code)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
			t.Errorf("GET %s Cache-Control = %q, want no-cache", target, got)
		}
		etag := rec.Header().Get("ETag")
		if !etagRe.MatchString(etag) {
			t.Errorf("GET %s ETag = %q, want quoted 16-hex hash", target, etag)
		}

		// Repeat GET with If-None-Match should answer 304 with no body.
		req304 := httptest.NewRequest(http.MethodGet, target, nil)
		req304.AddCookie(validGateCookie())
		req304.Header.Set("X-Reviewer-Token", "rev-test")
		req304.Header.Set("If-None-Match", etag)
		rec304 := httptest.NewRecorder()
		h.ServeHTTP(rec304, req304)

		if rec304.Code != http.StatusNotModified {
			t.Errorf("GET %s with If-None-Match: %s = %d, want 304", target, etag, rec304.Code)
		}
		if rec304.Body.Len() != 0 {
			t.Errorf("GET %s 304 response body has %d bytes, want 0", target, rec304.Body.Len())
		}
		if got := rec304.Header().Get("Cache-Control"); got != "no-cache" {
			t.Errorf("GET %s 304 Cache-Control = %q, want no-cache", target, got)
		}
		if got := rec304.Header().Get("ETag"); got != etag {
			t.Errorf("GET %s 304 ETag = %q, want %q", target, got, etag)
		}
	}
}

func TestStatic_ChangedFileDifferentETag(t *testing.T) {
	tmpDir := t.TempDir()
	filePath := filepath.Join(tmpDir, "style.css")
	if err := os.WriteFile(filePath, []byte("body { color: #0D1321; }"), 0600); err != nil {
		t.Fatalf("failed to write initial style.css: %v", err)
	}

	h1 := staticHandler(tmpDir, nil)
	rec1 := httptest.NewRecorder()
	h1.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/style.css", nil))
	etag1 := rec1.Header().Get("ETag")
	if etag1 == "" {
		t.Fatal("expected ETag for initial file, got empty")
	}

	// Change file content
	if err := os.WriteFile(filePath, []byte("body { color: #FFC107; font-size: 16px; }"), 0600); err != nil {
		t.Fatalf("failed to write modified style.css: %v", err)
	}

	h2 := staticHandler(tmpDir, nil)
	rec2 := httptest.NewRecorder()
	h2.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/style.css", nil))
	etag2 := rec2.Header().Get("ETag")
	if etag2 == "" {
		t.Fatal("expected ETag for modified file, got empty")
	}

	if etag1 == etag2 {
		t.Fatalf("expected changed file content to give different ETag, got %s == %s", etag1, etag2)
	}
}

func TestStatic_SecurityHeadersAndCacheControl(t *testing.T) {
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	})

	// /api/* endpoints must still send Cache-Control: no-store
	for _, apiTarget := range []string{"/api/overview", "/api/queue", "/api/jobs", "/api/accounts"} {
		rec := serve(h, http.MethodGet, apiTarget)
		if got := rec.Header().Get("Cache-Control"); got != "no-store" {
			t.Errorf("%s Cache-Control = %q, want no-store", apiTarget, got)
		}
	}

	// Static responses must carry existing security headers; "/" is no-store,
	// other assets are no-cache.
	for _, staticTarget := range []string{"/", "/login", "/style.css", "/js/boot.js", "/fonts/IBMPlexSansArabic-Regular.woff2"} {
		rec := serve(h, http.MethodGet, staticTarget)
		hdr := rec.Header()

		wantCC := "no-cache"
		if staticTarget == "/" || staticTarget == "/login" {
			wantCC = "no-store"
		}
		if got := hdr.Get("Cache-Control"); got != wantCC {
			t.Errorf("%s Cache-Control = %q, want %s", staticTarget, got, wantCC)
		}
		if got := hdr.Get("X-Content-Type-Options"); got != "nosniff" {
			t.Errorf("%s X-Content-Type-Options = %q, want nosniff", staticTarget, got)
		}
		if got := hdr.Get("Referrer-Policy"); got != "no-referrer" {
			t.Errorf("%s Referrer-Policy = %q, want no-referrer", staticTarget, got)
		}
		if got := hdr.Get("Permissions-Policy"); got != "camera=(), microphone=(), geolocation=()" {
			t.Errorf("%s Permissions-Policy = %q", staticTarget, got)
		}
		if got := hdr.Get("X-Frame-Options"); got != "DENY" {
			t.Errorf("%s X-Frame-Options = %q, want DENY", staticTarget, got)
		}
		if csp := hdr.Get("Content-Security-Policy"); !strings.Contains(csp, "default-src 'self'") {
			t.Errorf("%s CSP missing default-src: %q", staticTarget, csp)
		}
	}
}

func TestGate_PublicAllowListMatchesExpected(t *testing.T) {
	wantPublicAPI := map[string]bool{
		"/api/login/code":  true,
		"/api/login/token": true,
		"/api/logout":      true,
	}
	gotPublicAPI := map[string]bool{}
	for _, rt := range apiRoutes(nil) {
		if rt.public {
			gotPublicAPI[rt.path] = true
		}
	}
	if len(gotPublicAPI) != len(wantPublicAPI) {
		t.Fatalf("public API routes = %v, want %v", gotPublicAPI, wantPublicAPI)
	}
	for p := range wantPublicAPI {
		if !gotPublicAPI[p] {
			t.Errorf("missing expected public API route %q", p)
		}
	}

	wantPublicFiles := map[string]bool{
		"/":                                      true,
		"/login":                                 true,
		"/login.css":                             true,
		"/js/login.js":                           true,
		"/js/login-boot.js":                      true,
		"/js/core/i18n.js":                       true,
		"/js/core/theme.js":                      true,
		"/fonts/IBMPlexSansArabic-Regular.woff2": true,
		"/fonts/IBMPlexSansArabic-Medium.woff2":  true,
		"/fonts/IBMPlexSansArabic-SemiBold.woff2": true,
		"/fonts/IBMPlexSansArabic-Bold.woff2":     true,
	}
	if len(publicFiles) != len(wantPublicFiles) {
		t.Fatalf("publicFiles = %v, want %v", publicFiles, wantPublicFiles)
	}
	for p := range publicFiles {
		if !wantPublicFiles[p] {
			t.Errorf("unexpected public static file %q", p)
		}
		if _, ok := staticFiles[p]; !ok {
			t.Errorf("public static file %q is not in staticFiles", p)
		}
	}
}

func TestGate_RefusesClosedRoutesAndFiles(t *testing.T) {
	upstreamCalls := 0
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		upstreamCalls++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ticket":"tkt-1","expires_in":180}`))
	})

	// Baseline 404 for a non-existent file so closed console assets can be
	// checked for byte-for-byte indistinguishability.
	missingReq := httptest.NewRequest(http.MethodGet, "http://example.com/no-such-file", nil)
	missingRec := httptest.NewRecorder()
	h.ServeHTTP(missingRec, missingReq)
	if missingRec.Code != http.StatusNotFound {
		t.Fatalf("baseline /no-such-file = %d, want 404", missingRec.Code)
	}
	missingBody := missingRec.Body.String()

	expiredGate := gate.NewWithClock(testInternalToken, func() time.Time {
		return time.Now().Add(-13 * time.Hour)
	})
	expiredRec := httptest.NewRecorder()
	expiredGate.Open(expiredRec)
	expiredCookie := expiredRec.Result().Cookies()[0]

	forgedGate := gate.New("other-internal-token")
	forgedRec := httptest.NewRecorder()
	forgedGate.Open(forgedRec)
	forgedCookie := forgedRec.Result().Cookies()[0]

	realGate := gate.New(testInternalToken)
	devRec := httptest.NewRecorder()
	realGate.RememberDevice(devRec, httptest.NewRequest(http.MethodPost, "/", nil))
	deviceAsGateCookie := &http.Cookie{
		Name:  gate.GateCookie,
		Value: devRec.Result().Cookies()[0].Value,
	}

	cookieCases := []struct {
		name   string
		cookie *http.Cookie
	}{
		{"no cookie", nil},
		{"expired cookie", expiredCookie},
		{"forged cookie", forgedCookie},
		{"device cookie as gate", deviceAsGateCookie},
	}

	doReq := func(method, path string, c *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://example.com"+path, nil)
		if c != nil {
			req.AddCookie(c)
		}
		req.Header.Set("X-Reviewer-Token", "rev-test")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	for _, cc := range cookieCases {
		t.Run(cc.name, func(t *testing.T) {
			// Walk the entire apiRoutes table.
			for _, rt := range apiRoutes(nil) {
				if rt.public {
					continue
				}
				target := strings.ReplaceAll(rt.path, "{id}", "123")
				methods := slices.Clone(rt.methods)
				if !slices.Contains(methods, http.MethodGet) {
					methods = append(methods, http.MethodGet)
				}
				if !slices.Contains(methods, http.MethodPost) {
					methods = append(methods, http.MethodPost)
				}
				for _, m := range methods {
					rec := doReq(m, target, cc.cookie)
					if rec.Code != http.StatusUnauthorized {
						t.Errorf("%s %s = %d, want 401", m, target, rec.Code)
					}
					if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
						t.Errorf("%s %s Content-Type = %q, want application/json", m, target, ct)
					}
					if got := rec.Body.String(); got != `{"error":"unauthorized"}` {
						t.Errorf("%s %s body = %q, want {\"error\":\"unauthorized\"}", m, target, got)
					}
					if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
						t.Errorf("%s %s missing security headers", m, target)
					}
				}
			}

			// Walk the entire staticFiles map.
			for path := range staticFiles {
				if publicFiles[path] {
					rec := doReq(http.MethodGet, path, cc.cookie)
					if rec.Code != http.StatusOK {
						t.Errorf("public GET %s = %d, want 200", path, rec.Code)
					}
					continue
				}
				for _, m := range []string{http.MethodGet, http.MethodPost} {
					rec := doReq(m, path, cc.cookie)
					if rec.Code != http.StatusNotFound {
						t.Errorf("closed %s %s = %d, want 404", m, path, rec.Code)
					}
					if rec.Body.String() != missingBody {
						t.Errorf("closed %s %s body = %q, want %q", m, path, rec.Body.String(), missingBody)
					}
					if allow := rec.Header().Get("Allow"); allow != "" {
						t.Errorf("closed %s %s must not send Allow header, got %q", m, path, allow)
					}
					if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
						t.Errorf("closed %s %s missing security headers", m, path)
					}
				}
			}

			// Health endpoint stays open.
			if rec := doReq(http.MethodGet, "/healthz", cc.cookie); rec.Code != http.StatusOK {
				t.Errorf("GET /healthz = %d, want 200", rec.Code)
			}

			// Tricky and removed API paths must all answer 401 before ServeMux cleans them.
			for _, path := range []string{"/api", "/api/nope", "/api/login", "/api/login/../me", "/api//login"} {
				for _, m := range []string{http.MethodGet, http.MethodPost} {
					rec := doReq(m, path, cc.cookie)
					if rec.Code != http.StatusUnauthorized {
						t.Errorf("%s %s = %d, want 401", m, path, rec.Code)
					}
					if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
						t.Errorf("%s %s Content-Type = %q, want application/json", m, path, ct)
					}
					if got := rec.Body.String(); got != `{"error":"unauthorized"}` {
						t.Errorf("%s %s body = %q, want {\"error\":\"unauthorized\"}", m, path, got)
					}
				}
			}

			// Tricky non-API paths must answer the exact same 404 as /no-such-file.
			for _, path := range []string{"//index.html", "/js/../style.css", "/login/", "/INDEX.html"} {
				for _, m := range []string{http.MethodGet, http.MethodPost} {
					rec := doReq(m, path, cc.cookie)
					if rec.Code != http.StatusNotFound {
						t.Errorf("%s %s = %d, want 404", m, path, rec.Code)
					}
					if rec.Body.String() != missingBody {
						t.Errorf("%s %s body = %q, want %q", m, path, rec.Body.String(), missingBody)
					}
					if allow := rec.Header().Get("Allow"); allow != "" {
						t.Errorf("%s %s must not send Allow header, got %q", m, path, allow)
					}
				}
			}
		})
	}

	if upstreamCalls != 0 {
		t.Fatalf("refused requests reached upstream %d times", upstreamCalls)
	}

	// GET /api/login is not served: with an open gate it answers like any unknown /api/ path.
	nopeRec := serve(h, http.MethodGet, "/api/nope")
	loginRec := serve(h, http.MethodGet, "/api/login")
	if loginRec.Code != http.StatusNotFound || loginRec.Body.String() != nopeRec.Body.String() {
		t.Errorf("GET /api/login with gate = %d %q, want %d %q", loginRec.Code, loginRec.Body.String(), http.StatusNotFound, nopeRec.Body.String())
	}
	if upstreamCalls != 0 {
		t.Fatalf("GET /api/login reached upstream %d times", upstreamCalls)
	}

	// Public API route POST /api/login/code is allowed without a cookie and reaches upstream.
	codeReq := httptest.NewRequest(http.MethodPost, "http://example.com/api/login/code", strings.NewReader(`{"code":"123456"}`))
	codeRec := httptest.NewRecorder()
	h.ServeHTTP(codeRec, codeReq)
	if codeRec.Code != http.StatusOK || upstreamCalls != 1 {
		t.Errorf("POST /api/login/code without cookie = %d (upstream calls %d), want 200 (1 call)", codeRec.Code, upstreamCalls)
	}
}

func TestRootAndLogin_PagesNoStoreAndNo304(t *testing.T) {
	loginHTML, err := os.ReadFile("../../web/login.html")
	if err != nil {
		t.Fatalf("read login.html: %v", err)
	}
	indexHTML, err := os.ReadFile("../../web/index.html")
	if err != nil {
		t.Fatalf("read index.html: %v", err)
	}
	if string(loginHTML) == string(indexHTML) {
		t.Fatal("login.html and index.html must differ")
	}

	h := testHandler(t, func(http.ResponseWriter, *http.Request) {})

	cases := []struct {
		name     string
		path     string
		withGate bool
		wantBody string
	}{
		{"/ without cookie serves login", "/", false, string(loginHTML)},
		{"/ with cookie serves console", "/", true, string(indexHTML)},
		{"/login without cookie serves login", "/login", false, string(loginHTML)},
		{"/login with cookie still serves login", "/login", true, string(loginHTML)},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			if tc.withGate {
				req.AddCookie(validGateCookie())
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200", rec.Code)
			}
			if rec.Body.String() != tc.wantBody {
				t.Errorf("body mismatch for %s (withGate=%v)", tc.path, tc.withGate)
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Errorf("Cache-Control = %q, want no-store", got)
			}
			if etag := rec.Header().Get("ETag"); etag != "" {
				t.Errorf("ETag = %q, want empty", etag)
			}

			// Conditional and range headers must be dropped so 304/206/412 never occur.
			condReq := httptest.NewRequest(http.MethodGet, tc.path, nil)
			if tc.withGate {
				condReq.AddCookie(validGateCookie())
			}
			condReq.Header.Set("If-None-Match", `"0123456789abcdef"`)
			condReq.Header.Set("If-Modified-Since", "Wed, 21 Oct 2099 07:28:00 GMT")
			condReq.Header.Set("If-Match", `"wrong"`)
			condReq.Header.Set("If-Unmodified-Since", "Mon, 01 Jan 1990 00:00:00 GMT")
			condReq.Header.Set("Range", "bytes=0-10")
			condRec := httptest.NewRecorder()
			h.ServeHTTP(condRec, condReq)

			if condRec.Code != http.StatusOK {
				t.Errorf("conditional GET %s = %d, want 200", tc.path, condRec.Code)
			}
			if condRec.Body.String() != tc.wantBody {
				t.Errorf("conditional GET %s returned partial or wrong body", tc.path)
			}
		})
	}
}

func TestCrossOriginProtection_RefusesCrossSiteLoginCode(t *testing.T) {
	upstreamCalls := 0
	h := testHandler(t, func(w http.ResponseWriter, _ *http.Request) {
		upstreamCalls++
		w.WriteHeader(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "http://example.com/api/login/code", strings.NewReader(`{"code":"123456"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("cross-site POST /api/login/code = %d, want 403", rec.Code)
	}
	if upstreamCalls != 0 {
		t.Errorf("cross-site POST reached upstream %d times", upstreamCalls)
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("cross-site refusal missing security headers")
	}
}

func TestNewHandler_PanicsWithoutGate(t *testing.T) {
	for _, tc := range []struct {
		name string
		p    *proxy.ReviewerProxy
	}{
		{"nil proxy", nil},
		{"nil gate", proxy.New("", "http://example.com", nil)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if recover() == nil {
					t.Errorf("expected panic for %s", tc.name)
				}
			}()
			newHandler(tc.p, "../../web")
		})
	}
}

func TestPublicFiles_NoSensitiveWords(t *testing.T) {
	h := testHandler(t, func(http.ResponseWriter, *http.Request) {})
	forbidden := []string{"console", "reviewer", "kyc", "waddify", "كونسول"}

	checked := 0
	for path := range publicFiles {
		if strings.HasSuffix(path, ".woff2") {
			continue
		}
		checked++
		req := httptest.NewRequest(http.MethodGet, "http://example.com"+path, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s without cookie = %d, want 200", path, rec.Code)
		}
		body := strings.ToLower(rec.Body.String())
		for _, word := range forbidden {
			if strings.Contains(body, word) {
				t.Errorf("public file %s contains forbidden word %q", path, word)
			}
		}
	}
	if checked == 0 {
		t.Fatal("expected at least one text file in publicFiles")
	}
}

func TestLogout_TwoSessionsSecondEndsWithoutGateCookie(t *testing.T) {
	var tokens []string
	h := testHandler(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/admin/logout" {
			tokens = append(tokens, r.Header.Get("X-Reviewer-Token"))
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})

	// Tab 1 signs out with the gate cookie: closes the gate and ends session-1.
	req1 := httptest.NewRequest(http.MethodPost, "http://example.com/api/logout", strings.NewReader(`{}`))
	req1.AddCookie(validGateCookie())
	req1.Header.Set("X-Reviewer-Token", "session-1")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("first logout = %d, want 200: %s", rec1.Code, rec1.Body.String())
	}
	var closedGate bool
	for _, c := range rec1.Result().Cookies() {
		if c.Name == gate.GateCookie && c.MaxAge == -1 {
			closedGate = true
		}
	}
	if !closedGate {
		t.Fatalf("first logout did not close %s cookie", gate.GateCookie)
	}

	// Tab 2 signs out AFTER the gate cookie is gone: still reaches upstream with session-2.
	req2 := httptest.NewRequest(http.MethodPost, "http://example.com/api/logout", strings.NewReader(`{"keep_gate":true}`))
	req2.Header.Set("X-Reviewer-Token", "session-2")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("second logout without gate cookie = %d, want 200: %s", rec2.Code, rec2.Body.String())
	}
	if !slices.Equal(tokens, []string{"session-1", "session-2"}) {
		t.Errorf("upstream logout tokens = %v, want [session-1 session-2]", tokens)
	}

	// Without X-Reviewer-Token, no upstream call is made.
	reqNoTok := httptest.NewRequest(http.MethodPost, "http://example.com/api/logout", strings.NewReader(`{}`))
	recNoTok := httptest.NewRecorder()
	h.ServeHTTP(recNoTok, reqNoTok)
	if recNoTok.Code != http.StatusOK {
		t.Fatalf("logout without token = %d, want 200", recNoTok.Code)
	}
	if len(tokens) != 2 {
		t.Errorf("logout without token called upstream: tokens = %v", tokens)
	}

	// Cross-site POST /api/logout is still refused.
	reqCross := httptest.NewRequest(http.MethodPost, "http://example.com/api/logout", strings.NewReader(`{}`))
	reqCross.Header.Set("X-Reviewer-Token", "session-3")
	reqCross.Header.Set("Sec-Fetch-Site", "cross-site")
	recCross := httptest.NewRecorder()
	h.ServeHTTP(recCross, reqCross)
	if recCross.Code != http.StatusForbidden {
		t.Fatalf("cross-site logout = %d, want 403", recCross.Code)
	}
	if len(tokens) != 2 {
		t.Errorf("cross-site logout reached upstream: tokens = %v", tokens)
	}
}
