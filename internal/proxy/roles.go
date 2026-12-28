package proxy

import (
	"net/http"
	"net/url"
	"strings"
)

// Custom roles (saas-core ADMIN_API § 14). auth-service allows admins only and
// refuses every critical permission; the proxy forwards the known fields.

type roleRequest struct {
	Name        string   `json:"name,omitempty"`
	Permissions []string `json:"permissions,omitempty"`
	Reason      string   `json:"reason"`
}

func (req *roleRequest) reason() string { return req.Reason }

// Roles proxies GET /admin/roles (the roles, and what one can hold) and
// POST /admin/roles.
func (p *ReviewerProxy) Roles(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		p.forwardToService(w, r, p.authServiceURL, "/admin/roles")
		return
	}
	p.changeWithReason(w, r, &roleRequest{}, "/admin/roles")
}

// UpdateRole proxies POST /admin/roles/{id}.
func (p *ReviewerProxy) UpdateRole(w http.ResponseWriter, r *http.Request) {
	p.roleChange(w, r, "")
}

// DeleteRole proxies POST /admin/roles/{id}/delete.
func (p *ReviewerProxy) DeleteRole(w http.ResponseWriter, r *http.Request) {
	p.roleChange(w, r, "/delete")
}

func (p *ReviewerProxy) roleChange(w http.ResponseWriter, r *http.Request, suffix string) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		http.Error(w, `{"error":"role id is required"}`, http.StatusBadRequest)
		return
	}
	p.changeWithReason(w, r, &roleRequest{}, "/admin/roles/"+url.PathEscape(id)+suffix)
}
