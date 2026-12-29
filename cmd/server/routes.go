package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/omarmaarouf18/kyc-reviewer-console/internal/gate"
	"github.com/omarmaarouf18/kyc-reviewer-console/internal/proxy"
)

// route is one API endpoint and the only methods it accepts.
type route struct {
	path    string
	methods []string
	handler http.HandlerFunc
	public  bool
}

func apiRoutes(p *proxy.ReviewerProxy) []route {
	get := []string{http.MethodGet}
	post := []string{http.MethodPost}
	return []route{
		{path: "/api/login", methods: get, handler: p.Login, public: true},
		{path: "/api/login/code", methods: post, handler: p.LoginCode, public: true},
		{path: "/api/login/token", methods: post, handler: p.LoginToken, public: true},
		{path: "/api/logout", methods: post, handler: p.Logout, public: true},
		{path: "/api/overview", methods: get, handler: p.Overview},
		{path: "/api/overview/trends", methods: get, handler: p.OverviewTrends},
		{path: "/api/services", methods: get, handler: p.Services},
		{path: "/api/services/{id}", methods: get, handler: p.Service},
		{path: "/api/services/{id}/photo", methods: get, handler: p.ServicePhoto},
		{path: "/api/services/{id}/hide", methods: post, handler: p.HideService},
		{path: "/api/services/{id}/unhide", methods: post, handler: p.UnhideService},
		{path: "/api/services/{id}/photo/remove", methods: post, handler: p.RemoveServicePhoto},
		{path: "/api/jobs", methods: get, handler: p.Jobs},
		{path: "/api/jobs/{id}", methods: get, handler: p.JobDetail},
		{path: "/api/jobs/{id}/cancel", methods: post, handler: p.CancelJob},
		{path: "/api/jobs/{id}/reveal-phones", methods: post, handler: p.RevealJobPhones},
		{path: "/api/jobs/{id}/complete-stuck-cod", methods: post, handler: p.CompleteStuckCOD},
		{path: "/api/queue", methods: get, handler: p.Queue},
		{path: "/api/review", methods: post, handler: p.Review},
		{path: "/api/documents/view", methods: get, handler: p.DocumentView},
		{path: "/api/documents/user", methods: get, handler: p.UserDocuments},
		{path: "/api/accounts", methods: get, handler: p.Accounts},
		{path: "/api/accounts/{id}", methods: get, handler: p.Account},
		{path: "/api/accounts/{id}/activity", methods: get, handler: p.AccountActivity},
		{path: "/api/accounts/suspend", methods: post, handler: p.Suspend},
		{path: "/api/accounts/reactivate", methods: post, handler: p.Reactivate},
		{path: "/api/reconciliation/queue", methods: get, handler: p.ReconciliationQueue},
		{path: "/api/reconciliation/resolve", methods: post, handler: p.ResolveReconciliation},
		{path: "/api/subscriptions", methods: get, handler: p.Subscriptions},
		{path: "/api/subscriptions/queue", methods: get, handler: p.SubscriptionQueue},
		{path: "/api/subscriptions/activate", methods: post, handler: p.ActivateSubscription},
		{path: "/api/subscriptions/revoke", methods: post, handler: p.RevokeSubscription},
		{path: "/api/payouts", methods: get, handler: p.Payouts},
		{path: "/api/payouts/reject", methods: post, handler: p.RejectPayout},
		{path: "/api/payouts/reveal-account", methods: post, handler: p.RevealPayoutAccount},
		{path: "/api/me", methods: get, handler: p.Me},
		{path: "/api/staff", methods: get, handler: p.Staff},
		{path: "/api/approvals", methods: []string{http.MethodGet, http.MethodPost}, handler: p.Approvals},
		{path: "/api/approvals/{id}/approve", methods: post, handler: p.ApproveRequest},
		{path: "/api/approvals/{id}/reject", methods: post, handler: p.RejectRequest},
		{path: "/api/approvals/{id}/cancel", methods: post, handler: p.CancelRequest},
		{path: "/api/team", methods: []string{http.MethodGet, http.MethodPost}, handler: p.Team},
		{path: "/api/team/{id}/role", methods: post, handler: p.TeamRole},
		{path: "/api/team/{id}/stop", methods: post, handler: p.TeamStop},
		{path: "/api/team/{id}/token", methods: post, handler: p.TeamToken},
		{path: "/api/team/{id}/register", methods: post, handler: p.TeamRegister},
		{path: "/api/roles", methods: []string{http.MethodGet, http.MethodPost}, handler: p.Roles},
		{path: "/api/roles/{id}", methods: post, handler: p.UpdateRole},
		{path: "/api/roles/{id}/delete", methods: post, handler: p.DeleteRole},
		{path: "/api/audit", methods: get, handler: p.Audit},
		{path: "/api/version", methods: []string{http.MethodGet, http.MethodPut}, handler: p.Version},
		{path: "/api/notifications/send", methods: post, handler: p.NotificationSend},
		{path: "/api/notifications/sends", methods: get, handler: p.NotificationSends},
		{path: "/api/notifications/sends/{id}", methods: get, handler: p.NotificationSendDetail},
		{path: "/api/tickets", methods: get, handler: p.Tickets},
		{path: "/api/tickets/accept", methods: post, handler: p.AcceptTicket},
		{path: "/api/tickets/transfer", methods: post, handler: p.TransferTicket},
		{path: "/api/tickets/history", methods: get, handler: p.TicketsHistory},
		{path: "/api/chat/history", methods: get, handler: p.TicketsHistory},
		{path: "/api/tickets/resolve", methods: post, handler: p.ResolveTicket},
		{path: "/api/tickets/attachment", methods: post, handler: p.TicketAttachment},
		{path: "/api/chat/attachments/view", methods: get, handler: p.AttachmentView},
		{path: "/api/chat/ws", methods: get, handler: p.ChatWebSocket},
	}
}

// newHandler builds the console's full HTTP surface: API routes, the static
// UI, the sign-in gate, cross-origin protection, and security headers.
func newHandler(p *proxy.ReviewerProxy, webDir string) http.Handler {
	if p == nil || p.Gate() == nil {
		panic("server: proxy gate is nil")
	}
	g := p.Gate()
	mux := http.NewServeMux()
	mux.Handle("/healthz", allowMethods([]string{http.MethodGet, http.MethodHead}, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	public := map[string]bool{"/healthz": true}
	for path := range publicFiles {
		if _, ok := staticFiles[path]; ok {
			public[path] = true
		}
	}
	for _, rt := range apiRoutes(p) {
		mux.Handle(rt.path, allowMethods(rt.methods, rt.handler))
		if rt.public {
			public[rt.path] = true
		}
	}
	mux.Handle("/", staticHandler(webDir, g))
	return securityHeaders(http.NewCrossOriginProtection().Handler(gateMiddleware(g, public, mux)))
}

// gateMiddleware checks the signed gate cookie on the exact request path
// before ServeMux runs so path cleaning cannot leak or redirect closed routes.
func gateMiddleware(g *gate.Gate, public map[string]bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !public[r.URL.Path] && !g.IsOpen(r) {
			if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = w.Write([]byte(`{"error":"unauthorized"}`))
				return
			}
			http.NotFound(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// allowMethods answers 405 (with an Allow header) before the handler runs
// for any method outside the route's allow-list.
func allowMethods(methods []string, h http.HandlerFunc) http.Handler {
	allow := strings.Join(methods, ", ")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(methods, r.Method) {
			w.Header().Set("Allow", allow)
			http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
			return
		}
		h(w, r)
	})
}

// staticFiles is the complete set of UI assets served from webDir; anything
// else under web/ (tests, the DOM shim) is never exposed. Frontend code lives
// in native ES modules under web/js/ (CONSOLE-V2 item 1): every module is
// listed explicitly, no wildcard — files must NOT be served just because
// they sit in web/js/.
var staticFiles = map[string]string{
	"/":                          "index.html",
	"/login":                     "login.html",
	"/login.css":                 "login.css",
	"/index.html":                "index.html",
	"/style.css":                 "style.css",
	"/js/login.js":               "js/login.js",
	"/js/login-boot.js":          "js/login-boot.js",
	"/js/boot.js":                "js/boot.js",
	"/js/main.js":                "js/main.js",
	"/js/app.js":                 "js/app.js",
	"/js/core/api.js":            "js/core/api.js",
	"/js/core/dom.js":            "js/core/dom.js",
	"/js/core/filters.js":        "js/core/filters.js",
	"/js/core/format.js":         "js/core/format.js",
	"/js/core/i18n.js":           "js/core/i18n.js",
	"/js/core/approvals.js":      "js/core/approvals.js",
	"/js/core/cod-banner.js":     "js/core/cod-banner.js",
	"/js/core/documents.js":      "js/core/documents.js",
	"/js/core/labels.js":         "js/core/labels.js",
	"/js/core/links.js":          "js/core/links.js",
	"/js/core/pages.js":          "js/core/pages.js",
	"/js/core/permissions.js":    "js/core/permissions.js",
	"/js/core/roles.js":          "js/core/roles.js",
	"/js/core/router.js":         "js/core/router.js",
	"/js/core/session.js":        "js/core/session.js",
	"/js/core/staff.js":          "js/core/staff.js",
	"/js/core/state.js":          "js/core/state.js",
	"/js/core/theme.js":          "js/core/theme.js",
	"/js/core/ui/dialog.js":      "js/core/ui/dialog.js",
	"/js/core/ui/ids.js":         "js/core/ui/ids.js",
	"/js/core/ui/profile.js":     "js/core/ui/profile.js",
	"/js/core/ui/viewer.js":      "js/core/ui/viewer.js",
	"/js/core/ui/search.js":      "js/core/ui/search.js",
	"/js/core/ui/table.js":       "js/core/ui/table.js",
	"/js/core/ui/toast.js":       "js/core/ui/toast.js",
	"/js/pages/accounts.js":      "js/pages/accounts.js",
	"/js/pages/account.js":       "js/pages/account.js",
	"/js/pages/disputes.js":      "js/pages/disputes.js",
	"/js/pages/kyc.js":           "js/pages/kyc.js",
	"/js/pages/payouts.js":       "js/pages/payouts.js",
	"/js/pages/subscriptions.js": "js/pages/subscriptions.js",
	"/js/pages/tickets.js":       "js/pages/tickets.js",
	"/js/pages/overview.js":      "js/pages/overview.js",
	"/js/pages/jobs.js":          "js/pages/jobs.js",
	"/js/pages/services.js":      "js/pages/services.js",
	"/js/pages/service.js":       "js/pages/service.js",
	"/js/pages/audit.js":         "js/pages/audit.js",
	"/js/pages/trends.js":        "js/pages/trends.js",
	"/js/pages/versions.js":      "js/pages/versions.js",
	"/js/pages/notifications.js": "js/pages/notifications.js",
	"/js/pages/team.js":          "js/pages/team.js",
	"/js/pages/roles.js":         "js/pages/roles.js",
	"/js/pages/approvals.js":     "js/pages/approvals.js",
	// Bundled IBM Plex Sans Arabic (CONSOLE-V2 item 2), OFL license in web/fonts/.
	"/fonts/IBMPlexSansArabic-Regular.woff2":  "fonts/IBMPlexSansArabic-Regular.woff2",
	"/fonts/IBMPlexSansArabic-Medium.woff2":   "fonts/IBMPlexSansArabic-Medium.woff2",
	"/fonts/IBMPlexSansArabic-SemiBold.woff2": "fonts/IBMPlexSansArabic-SemiBold.woff2",
	"/fonts/IBMPlexSansArabic-Bold.woff2":     "fonts/IBMPlexSansArabic-Bold.woff2",
}

// publicFiles is the subset of staticFiles served without a gate cookie.
// Anything not listed here requires the cookie.
var publicFiles = map[string]bool{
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

// staticETags computes the strong ETag (SHA-256 first 16 hex characters, quoted)
// for every entry in staticFiles. Files are read once at startup. If a file is
// missing on disk, it is omitted from the cache so that it 404s at request time
// through http.ServeFile, preserving existing missing-file behaviour.
func staticETags(webDir string) map[string]string {
	contentHashes := make(map[string]string)
	subFS := os.DirFS(webDir)
	for _, relPath := range staticFiles {
		if _, exists := contentHashes[relPath]; exists {
			continue
		}
		data, err := fs.ReadFile(subFS, relPath)
		if err != nil {
			continue
		}
		sum := sha256.Sum256(data)
		contentHashes[relPath] = fmt.Sprintf("%q", hex.EncodeToString(sum[:])[:16])
	}

	etags := make(map[string]string, len(staticFiles))
	for urlPath, relPath := range staticFiles {
		if urlPath == "/" || urlPath == "/login" {
			continue
		}
		if etag, ok := contentHashes[relPath]; ok {
			etags[urlPath] = etag
		}
	}
	return etags
}

func staticHandler(webDir string, g *gate.Gate) http.Handler {
	etags := staticETags(webDir)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name, ok := staticFiles[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if r.URL.Path == "/" || r.URL.Path == "/login" {
			if r.URL.Path == "/" && (g == nil || !g.IsOpen(r)) {
				name = "login.html"
			}
			w.Header().Set("Cache-Control", "no-store")
			req := r.Clone(r.Context())
			req.Header.Del("If-None-Match")
			req.Header.Del("If-Modified-Since")
			req.Header.Del("If-Match")
			req.Header.Del("If-Unmodified-Since")
			req.Header.Del("Range")
			http.ServeFile(w, req, filepath.Join(webDir, name))
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if etag, ok := etags[r.URL.Path]; ok {
			w.Header().Set("ETag", etag)
		}
		http.ServeFile(w, r, filepath.Join(webDir, name))
	})
}

// validHost guards the Host header before it is echoed into the CSP.
var validHost = regexp.MustCompile(`^[A-Za-z0-9.-]+(:[0-9]{1,5})?$`)

// contentSecurityPolicy allows only same-origin script/style/connect. The
// chat socket's ws(s):// origin is listed explicitly because older browsers
// do not treat 'self' as covering WebSocket schemes.
func contentSecurityPolicy(r *http.Request) string {
	connect := "'self'"
	if validHost.MatchString(r.Host) {
		connect += " wss://" + r.Host
		if r.TLS == nil && r.Header.Get("X-Forwarded-Proto") != "https" {
			connect += " ws://" + r.Host
		}
	}
	return strings.Join([]string{
		"default-src 'self'",
		"script-src 'self'",
		"style-src 'self'",
		"font-src 'self'",
		"img-src 'self' blob: data:",
		"connect-src " + connect,
		"frame-src blob:", // the PDF files of the viewer
		"object-src 'none'",
		"frame-ancestors 'none'",
		"base-uri 'none'",
		"form-action 'self'",
	}, "; ")
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", contentSecurityPolicy(r))
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("X-Frame-Options", "DENY")
		if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}
