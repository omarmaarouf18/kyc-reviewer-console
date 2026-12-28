package proxy

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"
)

// The console team (saas-core ADMIN_API § 14). auth-service allows admins
// only and checks every field; the proxy keeps the shared rule that a change
// carries a reason, and forwards nothing but the known fields.

type teamRequest struct {
	ID     string `json:"id,omitempty"`
	Name   string `json:"name,omitempty"`
	Role   string `json:"role,omitempty"`
	Reason string `json:"reason"`
	// CustomRoleID is the role to give when Role is "custom".
	CustomRoleID string `json:"custom_role_id,omitempty"`
}

func (req *teamRequest) reason() string { return req.Reason }

// withReason is the body of a change that is recorded with its reason.
type withReason interface{ reason() string }

// Team proxies GET /admin/team (the staff list) and POST /admin/team (add a
// member; the answer carries their token, once).
func (p *ReviewerProxy) Team(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		p.forwardToService(w, r, p.authServiceURL, "/admin/team")
		return
	}
	p.changeWithReason(w, r, &teamRequest{}, "/admin/team")
}

// Staff proxies GET /admin/staff: id, name and level of the staff who can
// sign in, for managers choosing who a ticket goes to.
func (p *ReviewerProxy) Staff(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"use GET"}`, http.StatusMethodNotAllowed)
		return
	}
	p.forwardToService(w, r, p.authServiceURL, "/admin/staff")
}

// TeamRole proxies POST /admin/team/{id}/role.
func (p *ReviewerProxy) TeamRole(w http.ResponseWriter, r *http.Request) {
	p.teamMemberChange(w, r, "role")
}

// TeamStop proxies POST /admin/team/{id}/stop.
func (p *ReviewerProxy) TeamStop(w http.ResponseWriter, r *http.Request) {
	p.teamMemberChange(w, r, "stop")
}

// TeamToken proxies POST /admin/team/{id}/token; the answer carries the new
// token, once.
func (p *ReviewerProxy) TeamToken(w http.ResponseWriter, r *http.Request) {
	p.teamMemberChange(w, r, "token")
}

func (p *ReviewerProxy) teamMemberChange(w http.ResponseWriter, r *http.Request, action string) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		http.Error(w, `{"error":"member id is required"}`, http.StatusBadRequest)
		return
	}
	p.changeWithReason(w, r, &teamRequest{}, "/admin/team/"+url.PathEscape(id)+"/"+action)
}

// changeWithReason reads the known fields into req and forwards only those.
func (p *ReviewerProxy) changeWithReason(w http.ResponseWriter, r *http.Request, req withReason, path string) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"use POST"}`, http.StatusMethodNotAllowed)
		return
	}
	if !decodeJSON(w, r, req) {
		return
	}
	if strings.TrimSpace(req.reason()) == "" || utf8.RuneCountInString(req.reason()) > 1000 {
		http.Error(w, `{"error":"reason is required (1-1000 characters)","code":"invalid_reason"}`, http.StatusBadRequest)
		return
	}
	payload, err := json.Marshal(req)
	if err != nil {
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(payload))
	p.forwardToService(w, r, p.authServiceURL, path)
}
