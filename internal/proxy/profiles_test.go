package proxy

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

// The account and service pages and the custom roles reach the right service,
// with the id escaped and only the known fields.
func TestProfilesAndRoles_Forwarding(t *testing.T) {
	for _, tc := range []struct {
		name, method, id, body, wantService, wantPath string
		wantBody                                      map[string]any
		handler                                       func(*ReviewerProxy) http.HandlerFunc
	}{
		{"account", http.MethodGet, "u/1", "", "auth", "/auth/accounts/u%2F1", nil, func(p *ReviewerProxy) http.HandlerFunc { return p.Account }},
		{"activity", http.MethodGet, "u1", "", "user", "/admin/accounts/u1", nil, func(p *ReviewerProxy) http.HandlerFunc { return p.AccountActivity }},
		{"service", http.MethodGet, "s1", "", "user", "/admin/services/s1", nil, func(p *ReviewerProxy) http.HandlerFunc { return p.Service }},
		{"photo", http.MethodGet, "s1", "", "user", "/admin/services/s1/photo", nil, func(p *ReviewerProxy) http.HandlerFunc { return p.ServicePhoto }},
		{"roles", http.MethodGet, "", "", "auth", "/admin/roles", nil, func(p *ReviewerProxy) http.HandlerFunc { return p.Roles }},
		{"add role", http.MethodPost, "", `{"name":"n","permissions":["jobs.view"],"reason":"r","x":1}`, "auth", "/admin/roles",
			map[string]any{"name": "n", "permissions": []any{"jobs.view"}, "reason": "r"}, func(p *ReviewerProxy) http.HandlerFunc { return p.Roles }},
		{"change role", http.MethodPost, "role-1", `{"name":"n","permissions":["jobs.view"],"reason":"r"}`, "auth", "/admin/roles/role-1",
			map[string]any{"name": "n", "permissions": []any{"jobs.view"}, "reason": "r"}, func(p *ReviewerProxy) http.HandlerFunc { return p.UpdateRole }},
		{"delete role", http.MethodPost, "role-1", `{"reason":"r"}`, "auth", "/admin/roles/role-1/delete",
			map[string]any{"reason": "r"}, func(p *ReviewerProxy) http.HandlerFunc { return p.DeleteRole }},
	} {
		var gotService, gotPath string
		stub := &upstreamStub{t: t, statusCode: http.StatusOK, responseBytes: []byte(`{}`)}
		serve := func(name string) *httptest.Server {
			return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotService, gotPath = name, r.URL.EscapedPath()
				stub.handler(w, r)
			}))
		}
		auth, user, chat := serve("auth"), serve("user"), serve("chat")
		p := NewWithServices("secret-internal-token", auth.URL, user.URL, chat.URL, auth.Client())
		req := httptest.NewRequest(tc.method, "/api/x", strings.NewReader(tc.body))
		req.Header.Set("X-Reviewer-Token", "tok")
		req.SetPathValue("id", tc.id)
		rec := httptest.NewRecorder()
		tc.handler(p)(rec, req)
		auth.Close()
		user.Close()
		chat.Close()
		if rec.Code != http.StatusOK || gotService != tc.wantService || gotPath != tc.wantPath {
			t.Errorf("%s: %d, reached %s %q", tc.name, rec.Code, gotService, gotPath)
		}
		if tc.wantBody != nil && !reflect.DeepEqual(stub.gotBody, tc.wantBody) {
			t.Errorf("%s sent %v, want %v", tc.name, stub.gotBody, tc.wantBody)
		}
	}
}

func TestProfilesAndRoles_BadRequests(t *testing.T) {
	p := NewWithServices("secret-internal-token", "http://127.0.0.1:1", "http://127.0.0.1:1", "http://127.0.0.1:1", http.DefaultClient)
	for _, tc := range []struct {
		name, method, id, body string
		handler                http.HandlerFunc
		want                   int
	}{
		{"no id", http.MethodGet, " ", "", p.Account, http.StatusBadRequest},
		{"a parent path", http.MethodGet, "..", "", p.Service, http.StatusBadRequest},
		{"wrong method", http.MethodPost, "s1", "", p.ServicePhoto, http.StatusMethodNotAllowed},
		{"no reason", http.MethodPost, "", `{"name":"n","permissions":["jobs.view"]}`, p.Roles, http.StatusBadRequest},
		{"role without an id", http.MethodPost, "", `{"reason":"r"}`, p.DeleteRole, http.StatusBadRequest},
	} {
		req := httptest.NewRequest(tc.method, "/api/x", strings.NewReader(tc.body))
		req.Header.Set("X-Reviewer-Token", "tok")
		req.SetPathValue("id", tc.id)
		rec := httptest.NewRecorder()
		tc.handler(rec, req)
		if rec.Code != tc.want {
			t.Errorf("%s: %d, want %d", tc.name, rec.Code, tc.want)
		}
	}
}
