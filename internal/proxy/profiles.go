package proxy

import (
	"net/http"
	"net/url"
	"strings"
)

// The page of one account and of one service (saas-core ADMIN_API § 7 and
// § 4). The services leave out what the reviewer may not see and name it in
// "hidden".

// Account proxies GET /auth/accounts/{id}: who the account is, its documents,
// its company or people.
func (p *ReviewerProxy) Account(w http.ResponseWriter, r *http.Request) {
	p.getByID(w, r, p.authServiceURL, "/auth/accounts/", "")
}

// AccountActivity proxies GET /admin/accounts/{id} of user-service: jobs,
// ratings, services, subscription, wallet and payouts.
func (p *ReviewerProxy) AccountActivity(w http.ResponseWriter, r *http.Request) {
	p.getByID(w, r, p.userServiceURL, "/admin/accounts/", "")
}

// Service proxies GET /admin/services/{id}.
func (p *ReviewerProxy) Service(w http.ResponseWriter, r *http.Request) {
	p.getByID(w, r, p.userServiceURL, "/admin/services/", "")
}

// ServicePhoto proxies GET /admin/services/{id}/photo, the image itself.
func (p *ReviewerProxy) ServicePhoto(w http.ResponseWriter, r *http.Request) {
	p.getByID(w, r, p.userServiceURL, "/admin/services/", "/photo")
}

func (p *ReviewerProxy) getByID(w http.ResponseWriter, r *http.Request, baseURL, prefix, suffix string) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"use GET"}`, http.StatusMethodNotAllowed)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" || id == "." || id == ".." {
		http.Error(w, `{"error":"id is required"}`, http.StatusBadRequest)
		return
	}
	p.forwardToService(w, r, baseURL, prefix+url.PathEscape(id)+suffix)
}
