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

	"github.com/omarmaarouf18/kyc-reviewer-console/internal/proxy"
)

// route is one API endpoint and the only methods it accepts.
type route struct {
	path    string
	methods []string
	handler http.HandlerFunc
}

func apiRoutes(p *proxy.ReviewerProxy) []route {
	get := []string{http.MethodGet}
	post := []string{http.MethodPost}
	return []route{
		{"/api/overview", get, p.Overview},
		{"/api/overview/trends", get, p.OverviewTrends},
		{"/api/services", get, p.Services},
		{"/api/services/{id}", get, p.Service},
		{"/api/services/{id}/photo", get, p.ServicePhoto},
		{"/api/services/{id}/hide", post, p.HideService},
		{"/api/services/{id}/unhide", post, p.UnhideService},
		{"/api/services/{id}/photo/remove", post, p.RemoveServicePhoto},
		{"/api/jobs", get, p.Jobs},
		{"/api/jobs/{id}", get, p.JobDetail},
		{"/api/jobs/{id}/cancel", post, p.CancelJob},
		{"/api/jobs/{id}/reveal-phones", post, p.RevealJobPhones},
		{"/api/jobs/{id}/complete-stuck-cod", post, p.CompleteStuckCOD},
		{"/api/queue", get, p.Queue},
		{"/api/review", post, p.Review},
		{"/api/documents/view", get, p.DocumentView},
		{"/api/documents/user", get, p.UserDocuments},
		{"/api/accounts", get, p.Accounts},
		{"/api/accounts/{id}", get, p.Account},
		{"/api/accounts/{id}/activity", get, p.AccountActivity},
		{"/api/accounts/suspend", post, p.Suspend},
		{"/api/accounts/reactivate", post, p.Reactivate},
		{"/api/reconciliation/queue", get, p.ReconciliationQueue},
		{"/api/reconciliation/resolve", post, p.ResolveReconciliation},
		{"/api/subscriptions", get, p.Subscriptions},
		{"/api/subscriptions/queue", get, p.SubscriptionQueue},
		{"/api/subscriptions/activate", post, p.ActivateSubscription},
		{"/api/subscriptions/revoke", post, p.RevokeSubscription},
		{"/api/payouts", get, p.Payouts},
		{"/api/payouts/reject", post, p.RejectPayout},
		{"/api/payouts/reveal-account", post, p.RevealPayoutAccount},
		{"/api/me", get, p.Me},
		{"/api/staff", get, p.Staff},
		{"/api/approvals", []string{http.MethodGet, http.MethodPost}, p.Approvals},
		{"/api/approvals/{id}/approve", post, p.ApproveRequest},
		{"/api/approvals/{id}/reject", post, p.RejectRequest},
		{"/api/approvals/{id}/cancel", post, p.CancelRequest},
		{"/api/team", []string{http.MethodGet, http.MethodPost}, p.Team},
		{"/api/team/{id}/role", post, p.TeamRole},
		{"/api/team/{id}/stop", post, p.TeamStop},
		{"/api/team/{id}/token", post, p.TeamToken},
		{"/api/roles", []string{http.MethodGet, http.MethodPost}, p.Roles},
		{"/api/roles/{id}", post, p.UpdateRole},
		{"/api/roles/{id}/delete", post, p.DeleteRole},
		{"/api/audit", get, p.Audit},
		{"/api/version", []string{http.MethodGet, http.MethodPut}, p.Version},
		{"/api/notifications/send", post, p.NotificationSend},
		{"/api/notifications/sends", get, p.NotificationSends},
		{"/api/notifications/sends/{id}", get, p.NotificationSendDetail},
		{"/api/tickets", get, p.Tickets},
		{"/api/tickets/accept", post, p.AcceptTicket},
		{"/api/tickets/transfer", post, p.TransferTicket},
		{"/api/tickets/history", get, p.TicketsHistory},
		{"/api/chat/history", get, p.TicketsHistory},
		{"/api/tickets/resolve", post, p.ResolveTicket},
		{"/api/tickets/attachment", post, p.TicketAttachment},
		{"/api/chat/attachments/view", get, p.AttachmentView},
		{"/api/chat/ws", get, p.ChatWebSocket},
	}
}

// newHandler builds the console's full HTTP surface: API routes, the static
// UI, and the security headers applied to every response.
func newHandler(p *proxy.ReviewerProxy, webDir string) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/healthz", allowMethods([]string{http.MethodGet, http.MethodHead}, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	for _, rt := range apiRoutes(p) {
		mux.Handle(rt.path, allowMethods(rt.methods, rt.handler))
	}
	mux.Handle("/", staticHandler(webDir))
	return securityHeaders(mux)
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
	"/index.html":                "index.html",
	"/style.css":                 "style.css",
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
		if etag, ok := contentHashes[relPath]; ok {
			etags[urlPath] = etag
		}
	}
	return etags
}

func staticHandler(webDir string) http.Handler {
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
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		next.ServeHTTP(w, r)
	})
}
