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

// Approval requests (saas-core ADMIN_API § 15). auth-service decides who may
// ask, see and decide; the proxy checks the reason and forwards nothing but
// the known fields.

type approvalRequest struct {
	Action   string          `json:"action"`
	TargetID string          `json:"target_id"`
	Params   json.RawMessage `json:"params,omitempty"`
	Reason   string          `json:"reason"`
}

type approvalDecision struct {
	Note string `json:"note"`
}

// Approvals proxies GET /admin/approvals (the requests the reviewer may see)
// and POST /admin/approvals (support asks management for an action).
func (p *ReviewerProxy) Approvals(w http.ResponseWriter, r *http.Request) {
	const path = "/admin/approvals"
	switch r.Method {
	case http.MethodGet:
		upstream := path
		if r.URL.RawQuery != "" {
			upstream += "?" + r.URL.RawQuery
		}
		p.forwardToService(w, r, p.authServiceURL, upstream)
	case http.MethodPost:
		var req approvalRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if strings.TrimSpace(req.Reason) == "" || utf8.RuneCountInString(req.Reason) > 1000 {
			http.Error(w, `{"error":"reason is required (1-1000 characters)","code":"invalid_reason"}`, http.StatusBadRequest)
			return
		}
		p.forwardApproval(w, r, req, path)
	default:
		http.Error(w, `{"error":"use GET or POST"}`, http.StatusMethodNotAllowed)
	}
}

// ApproveRequest proxies POST /admin/approvals/{id}/approve.
func (p *ReviewerProxy) ApproveRequest(w http.ResponseWriter, r *http.Request) {
	p.decideApproval(w, r, "approve")
}

// RejectRequest proxies POST /admin/approvals/{id}/reject.
func (p *ReviewerProxy) RejectRequest(w http.ResponseWriter, r *http.Request) {
	p.decideApproval(w, r, "reject")
}

// CancelRequest proxies POST /admin/approvals/{id}/cancel.
func (p *ReviewerProxy) CancelRequest(w http.ResponseWriter, r *http.Request) {
	p.decideApproval(w, r, "cancel")
}

func (p *ReviewerProxy) decideApproval(w http.ResponseWriter, r *http.Request, decision string) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"use POST"}`, http.StatusMethodNotAllowed)
		return
	}
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		http.Error(w, `{"error":"request id is required"}`, http.StatusBadRequest)
		return
	}
	var req approvalDecision
	if !decodeJSON(w, r, &req) {
		return
	}
	p.forwardApproval(w, r, req, "/admin/approvals/"+url.PathEscape(id)+"/"+decision)
}

func (p *ReviewerProxy) forwardApproval(w http.ResponseWriter, r *http.Request, body any, path string) {
	payload, err := json.Marshal(body)
	if err != nil {
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(payload))
	p.forwardToService(w, r, p.authServiceURL, path)
}
