package proxy

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"time"
)

const maxAuthFieldLen = 256

// authRefusal is the subset of upstream error fields surfaced to the sign-in
// and authenticator-registration flows. AttemptsLeft uses *int so 0 survives.
type authRefusal struct {
	Error        string `json:"error"`
	Code         string `json:"code,omitempty"`
	AttemptsLeft *int   `json:"attempts_left,omitempty"`
	RetryAfter   *int   `json:"retry_after,omitempty"`
}

func parseAuthRefusal(resp *http.Response) (authRefusal, bool) {
	mediaType, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		return authRefusal{}, false
	}
	var e authRefusal
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxErrorBody)).Decode(&e); err != nil || e.Error == "" {
		return authRefusal{}, false
	}
	return e, true
}

func relayAuthRefusal(w http.ResponseWriter, resp *http.Response, public bool, onRefusal func(authRefusal)) {
	e, ok := parseAuthRefusal(resp)
	if ok && public {
		switch e.Code {
		case "reviewer_token_expired":
			e.Code = "token_expired"
		case "reviewer_stopped":
			e.Code = "access_stopped"
		}
	}
	if ok && onRefusal != nil {
		onRefusal(e)
	}
	body := []byte(`{"error":"upstream error"}`)
	if ok {
		if b, err := json.Marshal(e); err == nil {
			body = b
		}
	}
	if ra := resp.Header.Get("Retry-After"); ra != "" {
		w.Header().Set("Retry-After", ra)
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"internal error"}`))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write(b)
}

// validHeaderToken rejects control characters and anything net/http refuses
// in a header value (non-ASCII bytes and DEL).
func validHeaderToken(s string) bool {
	for i := 0; i < len(s); i++ {
		b := s[i]
		if b < 0x20 || b >= 0x7f {
			return false
		}
	}
	return true
}

// Login proxies GET /admin/login and reports whether token-only sign-in is
// available.
func (p *ReviewerProxy) Login(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, `{"error":"use GET"}`, http.StatusMethodNotAllowed)
		return
	}
	const path = "/admin/login"
	// #nosec G704 //nolint:gosec -- scheme and host come exclusively from internal config
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, p.authServiceURL+path, nil)
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] failed to build upstream request for %s: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}
	req.Header.Set("X-Internal-Token", p.internalServiceToken)
	setConsoleClientIP(req, r)

	// #nosec G704 //nolint:gosec -- config-controlled host
	resp, err := p.client.Do(req)
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] upstream call to %s failed: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream unavailable"})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= http.StatusBadRequest {
		relayAuthRefusal(w, resp, true, nil)
		return
	}
	var out struct {
		TokenOnly bool `json:"token_only"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxErrorBody)).Decode(&out); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream error"})
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// LoginCode proxies POST /admin/login/code, stores the returned ticket in an
// HttpOnly cookie, and returns only expires_in.
func (p *ReviewerProxy) LoginCode(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"use POST"}`, http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	code := strings.TrimSpace(body.Code)
	if code == "" || len(code) > maxAuthFieldLen {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "code is required (1-256 characters)",
			"code":  "invalid_body",
		})
		return
	}
	if p.gate == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}

	payload, err := json.Marshal(struct {
		Code string `json:"code"`
	}{Code: code})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}

	const path = "/admin/login/code"
	// #nosec G704 //nolint:gosec -- scheme and host come exclusively from internal config
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, p.authServiceURL+path, bytes.NewReader(payload))
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] failed to build upstream request for %s: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", p.internalServiceToken)
	setConsoleClientIP(req, r)
	if dev := p.gate.Device(r); dev != "" {
		req.Header.Set(consoleDeviceHeader, dev)
	}

	// #nosec G704 //nolint:gosec -- config-controlled host
	resp, err := p.client.Do(req)
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] upstream call to %s failed: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream unavailable"})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= http.StatusBadRequest {
		relayAuthRefusal(w, resp, true, nil)
		return
	}
	var out struct {
		Ticket    string `json:"ticket"`
		ExpiresIn int    `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxErrorBody)).Decode(&out); err != nil || out.Ticket == "" {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream error"})
		return
	}
	if err := p.gate.SetTicket(w, out.Ticket, time.Duration(out.ExpiresIn)*time.Second); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"expires_in": out.ExpiresIn})
}

// LoginToken proxies POST /admin/login/token using the ticket cookie and the
// supplied reviewer token, opening the gate and remembering the device on success.
func (p *ReviewerProxy) LoginToken(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"use POST"}`, http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	token := strings.TrimSpace(body.Token)
	if token == "" || len(token) > maxAuthFieldLen || !validHeaderToken(token) {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "token is required (1-256 printable ASCII characters)",
			"code":  "invalid_body",
		})
		return
	}
	if p.gate == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}

	payload, err := json.Marshal(struct {
		Ticket string `json:"ticket"`
	}{Ticket: p.gate.Ticket(r)})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}

	const path = "/admin/login/token"
	// #nosec G704 //nolint:gosec -- scheme and host come exclusively from internal config
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, p.authServiceURL+path, bytes.NewReader(payload))
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] failed to build upstream request for %s: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Token", p.internalServiceToken)
	req.Header.Set(reviewerTokenHeader, token)
	setConsoleClientIP(req, r)
	if dev := p.gate.Device(r); dev != "" {
		req.Header.Set(consoleDeviceHeader, dev)
	}

	// #nosec G704 //nolint:gosec -- config-controlled host
	resp, err := p.client.Do(req)
	if err != nil {
		// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
		log.Printf("[CONSOLE] upstream call to %s failed: %v", path, upstreamErrText(err))
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream unavailable"})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= http.StatusBadRequest {
		relayAuthRefusal(w, resp, true, func(e authRefusal) {
			if e.Code == "code_used_up" || e.Code == "code_expired" {
				p.gate.ClearTicket(w)
			}
		})
		return
	}
	var out struct {
		Token     string `json:"token"`
		ExpiresIn int    `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxErrorBody)).Decode(&out); err != nil || strings.TrimSpace(out.Token) == "" {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "upstream error"})
		return
	}
	p.gate.Open(w)
	p.gate.RememberDevice(w, r)
	p.gate.ClearTicket(w)
	writeJSON(w, http.StatusOK, map[string]string{"token": out.Token})
}

// Logout proxies POST /admin/logout and closes the gate cookie unless the
// request body asks to keep it (e.g. an idle tab signing out on its own).
// The session token comes from X-Reviewer-Token first, or from the JSON body's
// "token" field (used by the public sign-in page). Any upstream error or
// non-2xx answer responds 502 session_not_ended while still closing the gate
// unless keep_gate is set.
func (p *ReviewerProxy) Logout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"use POST"}`, http.StatusMethodNotAllowed)
		return
	}
	var keepGate bool
	var bodyToken string
	if r.Body != nil {
		if r.ContentLength > maxJSONBody {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
			return
		}
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxJSONBody))
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
				return
			}
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "failed to read request body"})
			return
		}
		if len(bytes.TrimSpace(raw)) > 0 {
			var body struct {
				KeepGate bool   `json:"keep_gate"`
				Token    string `json:"token"`
			}
			if err := json.Unmarshal(raw, &body); err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON"})
				return
			}
			keepGate = body.KeepGate
			bodyToken = strings.TrimSpace(body.Token)
		}
	}

	reviewerToken := strings.TrimSpace(r.Header.Get(reviewerTokenHeader))
	if reviewerToken == "" && bodyToken != "" {
		if len(bodyToken) > maxAuthFieldLen || !validHeaderToken(bodyToken) {
			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "invalid token",
				"code":  "invalid_body",
			})
			return
		}
		reviewerToken = bodyToken
	}

	upstreamFailed := false
	if reviewerToken != "" {
		const path = "/admin/logout"
		// #nosec G704 //nolint:gosec -- scheme and host come exclusively from internal config
		req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, p.authServiceURL+path, nil)
		if err != nil {
			// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
			log.Printf("[CONSOLE] failed to build upstream request for %s: %v", path, upstreamErrText(err))
			upstreamFailed = true
		} else {
			req.Header.Set("X-Internal-Token", p.internalServiceToken)
			req.Header.Set(reviewerTokenHeader, reviewerToken)
			setConsoleClientIP(req, r)
			// #nosec G704 //nolint:gosec -- config-controlled host
			resp, err := p.client.Do(req)
			if err != nil {
				// #nosec G706 //nolint:gosec -- path is a constant and err text is sanitized
				log.Printf("[CONSOLE] upstream call to %s failed: %v", path, upstreamErrText(err))
				upstreamFailed = true
			} else {
				_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, maxErrorBody))
				_ = resp.Body.Close()
				if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
					upstreamFailed = true
				}
			}
		}
	}

	if !keepGate && p.gate != nil {
		p.gate.Close(w)
	}
	if upstreamFailed {
		writeJSON(w, http.StatusBadGateway, struct {
			Error string `json:"error"`
			Code  string `json:"code"`
		}{
			Error: "upstream unavailable",
			Code:  "session_not_ended",
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
