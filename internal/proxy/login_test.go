package proxy

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/omarmaarouf18/kyc-reviewer-console/internal/gate"
)

type loginStub struct {
	calls        int
	gotMethod    string
	gotPath      string
	gotHeaders   http.Header
	gotBody      map[string]any
	gotRawBody   string
	status       int
	respHeaders  map[string]string
	respBody     string
	contentType  string
	handleCustom func(w http.ResponseWriter, r *http.Request)
}

func (s *loginStub) handler(w http.ResponseWriter, r *http.Request) {
	s.calls++
	s.gotMethod = r.Method
	s.gotPath = r.URL.Path
	s.gotHeaders = r.Header.Clone()
	if r.Body != nil {
		b, _ := io.ReadAll(r.Body)
		s.gotRawBody = string(b)
		s.gotBody = nil
		if len(b) > 0 {
			_ = json.Unmarshal(b, &s.gotBody)
		}
	}
	if s.handleCustom != nil {
		s.handleCustom(w, r)
		return
	}
	for k, v := range s.respHeaders {
		w.Header().Set(k, v)
	}
	if s.contentType != "" {
		w.Header().Set("Content-Type", s.contentType)
	}
	w.WriteHeader(s.status)
	_, _ = w.Write([]byte(s.respBody))
}

func newLoginTestProxy(t *testing.T, stub *loginStub) (*ReviewerProxy, *gate.Gate) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(stub.handler))
	t.Cleanup(srv.Close)
	p := New("internal-login-secret", srv.URL, srv.Client())
	return p, p.Gate()
}

func findCookie(cookies []*http.Cookie, name string) *http.Cookie {
	for _, c := range cookies {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func reqWithCookie(c *http.Cookie) *http.Request {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.AddCookie(c)
	return req
}

func TestLogin_GetConfig(t *testing.T) {
	t.Run("success", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"token_only":true,"extra":"dropped"}`,
		}
		p, g := newLoginTestProxy(t, stub)

		devRec := httptest.NewRecorder()
		g.RememberDevice(devRec, httptest.NewRequest(http.MethodPost, "/", nil))

		req := httptest.NewRequest(http.MethodGet, "/api/login", nil)
		req.AddCookie(devRec.Result().Cookies()[0])
		req.Header.Set("X-Forwarded-For", "203.0.113.5")
		req.Header.Set("X-Console-Client-IP", "198.51.100.99")
		req.Header.Set("X-Console-Device", "spoofed-dev")
		rec := httptest.NewRecorder()
		p.Login(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
		}
		if rec.Body.String() != `{"token_only":true}` {
			t.Errorf("body = %q, want {\"token_only\":true}", rec.Body.String())
		}
		if stub.gotMethod != http.MethodGet || stub.gotPath != "/admin/login" {
			t.Errorf("upstream got %s %s", stub.gotMethod, stub.gotPath)
		}
		if stub.gotHeaders.Get("X-Internal-Token") != "internal-login-secret" {
			t.Errorf("missing X-Internal-Token")
		}
		if stub.gotHeaders.Get("X-Console-Client-IP") != "203.0.113.5" {
			t.Errorf("X-Console-Client-IP = %q, want 203.0.113.5", stub.gotHeaders.Get("X-Console-Client-IP"))
		}
		if dev := stub.gotHeaders.Get("X-Console-Device"); dev != "" {
			t.Errorf("GET /admin/login must not send X-Console-Device, got %q", dev)
		}
	})

	t.Run("upstream refusal and transport error", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusServiceUnavailable,
			contentType: "text/plain",
			respBody:    "maintenance",
		}
		p, _ := newLoginTestProxy(t, stub)
		rec := httptest.NewRecorder()
		p.Login(rec, httptest.NewRequest(http.MethodGet, "/api/login", nil))
		if rec.Code != http.StatusServiceUnavailable || rec.Body.String() != `{"error":"upstream error"}` {
			t.Errorf("non-JSON refusal = %d %s", rec.Code, rec.Body.String())
		}

		dead := httptest.NewServer(http.NotFoundHandler())
		deadURL := dead.URL
		dead.Close()
		pDead := New("internal-login-secret", deadURL, nil)
		recDead := httptest.NewRecorder()
		pDead.Login(recDead, httptest.NewRequest(http.MethodGet, "/api/login", nil))
		if recDead.Code != http.StatusBadGateway || recDead.Body.String() != `{"error":"upstream unavailable"}` {
			t.Errorf("transport error = %d %s", recDead.Code, recDead.Body.String())
		}
	})
}

func TestLoginCode_SuccessValidationAndRefusals(t *testing.T) {
	t.Run("success puts ticket in cookie only and caps lifetime at 5 minutes", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"ticket":"secret-ticket-xyz","expires_in":600}`,
		}
		p, g := newLoginTestProxy(t, stub)

		devRec := httptest.NewRecorder()
		g.RememberDevice(devRec, httptest.NewRequest(http.MethodPost, "/", nil))
		devCookie := devRec.Result().Cookies()[0]
		wantDevID := g.Device(reqWithCookie(devCookie))

		req := httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(`{"code":"  123456  ","extra":"ignored"}`))
		req.AddCookie(devCookie)
		req.Header.Set("X-Console-Device", "visitor-spoofed-device")
		req.Header.Set("X-Console-Client-IP", "198.51.100.99")
		rec := httptest.NewRecorder()
		p.LoginCode(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "secret-ticket-xyz") {
			t.Fatalf("ticket leaked into response body: %s", rec.Body.String())
		}
		if rec.Body.String() != `{"expires_in":600}` {
			t.Errorf("body = %q, want {\"expires_in\":600}", rec.Body.String())
		}
		if stub.gotPath != "/admin/login/code" || stub.gotRawBody != `{"code":"123456"}` {
			t.Errorf("upstream got %s %s", stub.gotPath, stub.gotRawBody)
		}
		if stub.gotHeaders.Get("X-Console-Device") != wantDevID {
			t.Errorf("X-Console-Device = %q, want %q", stub.gotHeaders.Get("X-Console-Device"), wantDevID)
		}
		if gotIP := stub.gotHeaders.Get("X-Console-Client-IP"); gotIP != "" {
			t.Errorf("visitor-sent X-Console-Client-IP leaked: %q", gotIP)
		}

		tkt := findCookie(rec.Result().Cookies(), gate.TicketCookie)
		if tkt == nil {
			t.Fatal("expected __Host-ticket cookie")
		}
		if tkt.Value != "secret-ticket-xyz" {
			t.Errorf("ticket cookie value = %q", tkt.Value)
		}
		if tkt.MaxAge != 300 {
			t.Errorf("ticket cookie MaxAge = %d, want capped at 300", tkt.MaxAge)
		}
	})

	t.Run("visitor X-Console-Device without valid cookie never reaches upstream", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"ticket":"tkt-1","expires_in":120}`,
		}
		p, _ := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(`{"code":"123456"}`))
		req.Header.Set("X-Console-Device", "spoofed-device-id")
		rec := httptest.NewRecorder()
		p.LoginCode(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d", rec.Code)
		}
		if got := stub.gotHeaders.Get("X-Console-Device"); got != "" {
			t.Errorf("visitor X-Console-Device reached upstream: %q", got)
		}
		tkt := findCookie(rec.Result().Cookies(), gate.TicketCookie)
		if tkt == nil || tkt.MaxAge != 120 {
			t.Errorf("ticket cookie = %+v, want MaxAge 120", tkt)
		}
	})

	t.Run("empty or oversized code refused locally", func(t *testing.T) {
		for _, tc := range []struct {
			name string
			body string
		}{
			{"empty", `{"code":""}`},
			{"whitespace", `{"code":"   "}`},
			{"too long", `{"code":"` + strings.Repeat("1", 257) + `"}`},
		} {
			t.Run(tc.name, func(t *testing.T) {
				stub := &loginStub{status: http.StatusOK}
				p, _ := newLoginTestProxy(t, stub)
				rec := httptest.NewRecorder()
				p.LoginCode(rec, httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(tc.body)))
				if rec.Code != http.StatusBadRequest {
					t.Errorf("status = %d, want 400", rec.Code)
				}
				if !strings.Contains(rec.Body.String(), `"code":"invalid_body"`) {
					t.Errorf("body = %s, want code invalid_body", rec.Body.String())
				}
				if stub.calls != 0 {
					t.Errorf("upstream called %d times", stub.calls)
				}
				if len(rec.Result().Cookies()) != 0 {
					t.Errorf("no cookies may be set on failure")
				}
			})
		}
	})

	t.Run("refusal preserves attempts_left 0, retry_after and Retry-After header", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusTooManyRequests,
			contentType: "application/json",
			respHeaders: map[string]string{"Retry-After": "90"},
			respBody:    `{"error":"locked","code":"locked","attempts_left":0,"retry_after":90,"debug":"secret"}`,
		}
		p, _ := newLoginTestProxy(t, stub)
		rec := httptest.NewRecorder()
		p.LoginCode(rec, httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(`{"code":"123456"}`)))

		if rec.Code != http.StatusTooManyRequests {
			t.Fatalf("status = %d, want 429", rec.Code)
		}
		if got := rec.Header().Get("Retry-After"); got != "90" {
			t.Errorf("Retry-After = %q, want 90", got)
		}
		want := `{"error":"locked","code":"locked","attempts_left":0,"retry_after":90}`
		if rec.Body.String() != want {
			t.Errorf("body = %s, want %s", rec.Body.String(), want)
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("no cookies may be set on refusal")
		}
	})
}

func TestLoginToken_SuccessValidationRefusalsAndTicketClearing(t *testing.T) {
	t.Run("success opens gate, remembers device, clears ticket, returns token", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"token":"session-tok-999","expires_in":43200}`,
		}
		p, g := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"  rev-secret-1  "}`))
		req.AddCookie(&http.Cookie{Name: gate.TicketCookie, Value: "tkt-valid-1"})
		req.Header.Set("X-Forwarded-For", "203.0.113.42")
		req.Header.Set("X-Console-Client-IP", "198.51.100.77")
		req.Header.Set("X-Console-Device", "spoofed-dev")
		rec := httptest.NewRecorder()
		p.LoginToken(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
		}
		if rec.Body.String() != `{"token":"session-tok-999"}` {
			t.Errorf("body = %q, want {\"token\":\"session-tok-999\"}", rec.Body.String())
		}
		if stub.gotPath != "/admin/login/token" || stub.gotRawBody != `{"ticket":"tkt-valid-1"}` {
			t.Errorf("upstream got %s %s", stub.gotPath, stub.gotRawBody)
		}
		if stub.gotHeaders.Get("X-Reviewer-Token") != "rev-secret-1" {
			t.Errorf("X-Reviewer-Token = %q, want rev-secret-1", stub.gotHeaders.Get("X-Reviewer-Token"))
		}
		if stub.gotHeaders.Get("X-Console-Client-IP") != "203.0.113.42" {
			t.Errorf("X-Console-Client-IP = %q, want 203.0.113.42", stub.gotHeaders.Get("X-Console-Client-IP"))
		}
		if dev := stub.gotHeaders.Get("X-Console-Device"); dev != "" {
			t.Errorf("visitor X-Console-Device leaked: %q", dev)
		}

		cookies := rec.Result().Cookies()
		gateC := findCookie(cookies, gate.GateCookie)
		devC := findCookie(cookies, gate.DeviceCookie)
		tktC := findCookie(cookies, gate.TicketCookie)
		if gateC == nil || !g.IsOpen(reqWithCookie(gateC)) {
			t.Errorf("valid __Host-gate cookie not set")
		}
		if devC == nil || g.Device(reqWithCookie(devC)) == "" {
			t.Errorf("valid __Host-device cookie not set")
		}
		if tktC == nil || tktC.MaxAge != -1 {
			t.Errorf("__Host-ticket cookie not cleared: %+v", tktC)
		}
	})

	t.Run("no ticket cookie sends empty ticket and valid device cookie sends X-Console-Device", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"token":"session-tok-2","expires_in":43200}`,
		}
		p, g := newLoginTestProxy(t, stub)

		devRec := httptest.NewRecorder()
		g.RememberDevice(devRec, httptest.NewRequest(http.MethodPost, "/", nil))
		devCookie := devRec.Result().Cookies()[0]
		wantDevID := g.Device(reqWithCookie(devCookie))

		req := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"rev-tok"}`))
		req.AddCookie(devCookie)
		rec := httptest.NewRecorder()
		p.LoginToken(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d", rec.Code)
		}
		if stub.gotRawBody != `{"ticket":""}` {
			t.Errorf("upstream body = %s, want {\"ticket\":\"\"}", stub.gotRawBody)
		}
		if stub.gotHeaders.Get("X-Console-Device") != wantDevID {
			t.Errorf("X-Console-Device = %q, want %q", stub.gotHeaders.Get("X-Console-Device"), wantDevID)
		}
	})

	t.Run("empty upstream token is 502 with no cookies", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"token":"","expires_in":43200}`,
		}
		p, _ := newLoginTestProxy(t, stub)

		rec := httptest.NewRecorder()
		p.LoginToken(rec, httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"rev-tok"}`)))
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want 502", rec.Code)
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("no cookies may be set on empty upstream token, got %v", rec.Result().Cookies())
		}
	})

	t.Run("invalid tokens refused locally without upstream call", func(t *testing.T) {
		for _, tc := range []struct {
			name  string
			token string
		}{
			{"empty", ""},
			{"whitespace", "   "},
			{"too long", strings.Repeat("a", 257)},
			{"cr", "abc\rdef"},
			{"lf", "abc\ndef"},
			{"nul", "abc\x00def"},
			{"tab", "abc\tdef"},
			{"del", "abc\x7fdef"},
			{"non-ascii", "abc\u00e9def"},
		} {
			t.Run(tc.name, func(t *testing.T) {
				stub := &loginStub{status: http.StatusOK}
				p, _ := newLoginTestProxy(t, stub)
				raw, _ := json.Marshal(map[string]string{"token": tc.token})
				rec := httptest.NewRecorder()
				p.LoginToken(rec, httptest.NewRequest(http.MethodPost, "/api/login/token", bytes.NewReader(raw)))

				if rec.Code != http.StatusBadRequest {
					t.Errorf("status = %d, want 400", rec.Code)
				}
				if !strings.Contains(rec.Body.String(), `"code":"invalid_body"`) {
					t.Errorf("body = %s, want invalid_body", rec.Body.String())
				}
				if stub.calls != 0 {
					t.Errorf("upstream called %d times", stub.calls)
				}
				if len(rec.Result().Cookies()) != 0 {
					t.Errorf("no cookies may be set on invalid token")
				}
			})
		}
	})

	t.Run("code_used_up and code_expired clear ticket cookie; wrong_token does not", func(t *testing.T) {
		for _, tc := range []struct {
			code        string
			clearTicket bool
		}{
			{"code_used_up", true},
			{"code_expired", true},
			{"wrong_token", false},
			{"code_required", false},
		} {
			t.Run(tc.code, func(t *testing.T) {
				stub := &loginStub{
					status:      http.StatusUnauthorized,
					contentType: "application/json",
					respBody:    `{"error":"refused","code":"` + tc.code + `","attempts_left":0}`,
				}
				p, _ := newLoginTestProxy(t, stub)

				req := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"rev-tok"}`))
				req.AddCookie(&http.Cookie{Name: gate.TicketCookie, Value: "tkt-1"})
				rec := httptest.NewRecorder()
				p.LoginToken(rec, req)

				if rec.Code != http.StatusUnauthorized {
					t.Fatalf("status = %d, want 401", rec.Code)
				}
				want := `{"error":"refused","code":"` + tc.code + `","attempts_left":0}`
				if rec.Body.String() != want {
					t.Errorf("body = %s, want %s", rec.Body.String(), want)
				}
				cookies := rec.Result().Cookies()
				if findCookie(cookies, gate.GateCookie) != nil || findCookie(cookies, gate.DeviceCookie) != nil {
					t.Errorf("refusal must never set gate or device cookies")
				}
				tktC := findCookie(cookies, gate.TicketCookie)
				if tc.clearTicket && (tktC == nil || tktC.MaxAge != -1) {
					t.Errorf("%s must clear ticket cookie, got %+v", tc.code, tktC)
				}
				if !tc.clearTicket && tktC != nil {
					t.Errorf("%s must not clear ticket cookie, got %+v", tc.code, tktC)
				}
			})
		}
	})

	t.Run("sign-in routes remap reviewer codes so strangers do not see them", func(t *testing.T) {
		for _, tc := range []struct {
			upstream string
			want     string
		}{
			{"reviewer_token_expired", "token_expired"},
			{"reviewer_stopped", "access_stopped"},
		} {
			t.Run(tc.upstream, func(t *testing.T) {
				stub := &loginStub{
					status:      http.StatusUnauthorized,
					contentType: "application/json",
					respBody:    `{"error":"refused","code":"` + tc.upstream + `"}`,
				}
				p, _ := newLoginTestProxy(t, stub)

				req := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"rev-tok"}`))
				rec := httptest.NewRecorder()
				p.LoginToken(rec, req)

				want := `{"error":"refused","code":"` + tc.want + `"}`
				if rec.Body.String() != want {
					t.Errorf("LoginToken body = %s, want %s", rec.Body.String(), want)
				}
			})
		}
	})
}

func TestLogout_ClosesGateOrKeepsIt(t *testing.T) {
	t.Run("empty body calls upstream, closes gate, keeps device", func(t *testing.T) {
		stub := &loginStub{status: http.StatusOK, contentType: "application/json", respBody: `{"status":"ok"}`}
		p, _ := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/logout", nil)
		req.Header.Set("X-Reviewer-Token", "session-tok-1")
		rec := httptest.NewRecorder()
		p.Logout(rec, req)

		if rec.Code != http.StatusOK || rec.Body.String() != `{"status":"ok"}` {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		if stub.gotPath != "/admin/logout" || stub.gotHeaders.Get("X-Reviewer-Token") != "session-tok-1" {
			t.Errorf("upstream got path=%q token=%q", stub.gotPath, stub.gotHeaders.Get("X-Reviewer-Token"))
		}
		if dev := stub.gotHeaders.Get("X-Console-Device"); dev != "" {
			t.Errorf("logout must not send X-Console-Device, got %q", dev)
		}
		gateC := findCookie(rec.Result().Cookies(), gate.GateCookie)
		if gateC == nil || gateC.MaxAge != -1 {
			t.Errorf("expected closed gate cookie, got %+v", gateC)
		}
		if devC := findCookie(rec.Result().Cookies(), gate.DeviceCookie); devC != nil {
			t.Errorf("device cookie must not be touched on logout: %+v", devC)
		}
	})

	t.Run("keep_gate leaves gate cookie untouched", func(t *testing.T) {
		stub := &loginStub{status: http.StatusOK, contentType: "application/json", respBody: `{"status":"ok"}`}
		p, _ := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{"keep_gate":true}`))
		req.Header.Set("X-Reviewer-Token", "session-tok-1")
		rec := httptest.NewRecorder()
		p.Logout(rec, req)

		if rec.Code != http.StatusOK || rec.Body.String() != `{"status":"ok"}` {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		if stub.calls != 1 {
			t.Errorf("upstream calls = %d, want 1", stub.calls)
		}
		if len(rec.Result().Cookies()) != 0 {
			t.Errorf("keep_gate must not modify cookies, got %v", rec.Result().Cookies())
		}
	})

	t.Run("token from JSON body is used when header is absent; header takes precedence", func(t *testing.T) {
		stub := &loginStub{status: http.StatusNoContent}
		p, _ := newLoginTestProxy(t, stub)

		reqBody := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{"token":"body-sess-1","keep_gate":true}`))
		recBody := httptest.NewRecorder()
		p.Logout(recBody, reqBody)
		if recBody.Code != http.StatusOK || recBody.Body.String() != `{"status":"ok"}` {
			t.Fatalf("body token: got %d %s", recBody.Code, recBody.Body.String())
		}
		if stub.gotHeaders.Get("X-Reviewer-Token") != "body-sess-1" {
			t.Errorf("upstream token = %q, want body-sess-1", stub.gotHeaders.Get("X-Reviewer-Token"))
		}
		if len(recBody.Result().Cookies()) != 0 {
			t.Errorf("keep_gate must not modify cookies, got %v", recBody.Result().Cookies())
		}

		reqBoth := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{"token":"body-sess-2"}`))
		reqBoth.Header.Set("X-Reviewer-Token", "header-sess-1")
		recBoth := httptest.NewRecorder()
		p.Logout(recBoth, reqBoth)
		if recBoth.Code != http.StatusOK {
			t.Fatalf("both header and body: got %d %s", recBoth.Code, recBoth.Body.String())
		}
		if stub.gotHeaders.Get("X-Reviewer-Token") != "header-sess-1" {
			t.Errorf("header must take precedence, got %q", stub.gotHeaders.Get("X-Reviewer-Token"))
		}

		callsBefore := stub.calls
		reqBad := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{"token":"bad\rtok"}`))
		recBad := httptest.NewRecorder()
		p.Logout(recBad, reqBad)
		if recBad.Code != http.StatusBadRequest || !strings.Contains(recBad.Body.String(), `"code":"invalid_body"`) {
			t.Errorf("invalid body token: got %d %s, want 400 invalid_body", recBad.Code, recBad.Body.String())
		}
		if stub.calls != callsBefore {
			t.Errorf("invalid body token reached upstream")
		}
	})

	t.Run("upstream error or any non-2xx still closes gate and answers 502 session_not_ended", func(t *testing.T) {
		wantBody := `{"error":"upstream unavailable","code":"session_not_ended"}`

		dead := httptest.NewServer(http.NotFoundHandler())
		deadURL := dead.URL
		dead.Close()
		pDead := New("internal-login-secret", deadURL, nil)

		reqWithTok := httptest.NewRequest(http.MethodPost, "/api/logout", nil)
		reqWithTok.Header.Set("X-Reviewer-Token", "session-tok-1")
		rec1 := httptest.NewRecorder()
		pDead.Logout(rec1, reqWithTok)
		if rec1.Code != http.StatusBadGateway || rec1.Body.String() != wantBody {
			t.Errorf("upstream down: got %d %s, want 502 %s", rec1.Code, rec1.Body.String(), wantBody)
		}
		if gateC := findCookie(rec1.Result().Cookies(), gate.GateCookie); gateC == nil || gateC.MaxAge != -1 {
			t.Errorf("upstream down must still close gate, got %+v", gateC)
		}

		// Any upstream status outside 2xx (3xx, 4xx, 5xx) returns 502 and closes gate unless keep_gate is set.
		for _, status := range []int{
			http.StatusFound,
			http.StatusUnauthorized,
			http.StatusNotFound,
			http.StatusInternalServerError,
			http.StatusServiceUnavailable,
		} {
			stub := &loginStub{status: status, contentType: "application/json", respBody: `{"error":"refused"}`}
			pErr, _ := newLoginTestProxy(t, stub)

			req := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{}`))
			req.Header.Set("X-Reviewer-Token", "session-tok-1")
			rec := httptest.NewRecorder()
			pErr.Logout(rec, req)
			if rec.Code != http.StatusBadGateway || rec.Body.String() != wantBody {
				t.Errorf("upstream %d: got %d %s, want 502 %s", status, rec.Code, rec.Body.String(), wantBody)
			}
			if gateC := findCookie(rec.Result().Cookies(), gate.GateCookie); gateC == nil || gateC.MaxAge != -1 {
				t.Errorf("upstream %d must close gate, got %+v", status, gateC)
			}

			reqKeep := httptest.NewRequest(http.MethodPost, "/api/logout", strings.NewReader(`{"keep_gate":true}`))
			reqKeep.Header.Set("X-Reviewer-Token", "session-tok-1")
			recKeep := httptest.NewRecorder()
			pErr.Logout(recKeep, reqKeep)
			if recKeep.Code != http.StatusBadGateway || recKeep.Body.String() != wantBody {
				t.Errorf("upstream %d keep_gate: got %d %s", status, recKeep.Code, recKeep.Body.String())
			}
			if len(recKeep.Result().Cookies()) != 0 {
				t.Errorf("upstream %d keep_gate must not touch cookies, got %v", status, recKeep.Result().Cookies())
			}
		}

		// Without a token, no upstream call is made and the gate is closed with 200.
		rec2 := httptest.NewRecorder()
		pDead.Logout(rec2, httptest.NewRequest(http.MethodPost, "/api/logout", nil))
		if rec2.Code != http.StatusOK || rec2.Body.String() != `{"status":"ok"}` {
			t.Errorf("no token: got %d %s", rec2.Code, rec2.Body.String())
		}
		if gateC := findCookie(rec2.Result().Cookies(), gate.GateCookie); gateC == nil || gateC.MaxAge != -1 {
			t.Errorf("no token must still close gate, got %+v", gateC)
		}
	})
}

func TestTeamRegister_ForwardsOnlyCodeAndRelaysAuthRefusal(t *testing.T) {
	t.Run("success forwards only code", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusOK,
			contentType: "application/json",
			respBody:    `{"status":"registered"}`,
		}
		p, _ := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/team/rana/register", strings.NewReader(`{"code":" 654321 ","reason":"ignored","extra":1}`))
		req.SetPathValue("id", "rana")
		req.Header.Set("X-Reviewer-Token", "admin-tok")
		rec := httptest.NewRecorder()
		p.TeamRegister(rec, req)

		if rec.Code != http.StatusOK || rec.Body.String() != `{"status":"registered"}` {
			t.Fatalf("got %d %s", rec.Code, rec.Body.String())
		}
		if stub.gotPath != "/admin/team/rana/register" || stub.gotRawBody != `{"code":"654321"}` {
			t.Errorf("upstream got %s %s", stub.gotPath, stub.gotRawBody)
		}
		if stub.gotHeaders.Get("X-Reviewer-Token") != "admin-tok" {
			t.Errorf("missing X-Reviewer-Token")
		}
	})

	t.Run("refusal preserves attempts_left 0 and retry_after", func(t *testing.T) {
		stub := &loginStub{
			status:      http.StatusTooManyRequests,
			contentType: "application/json",
			respHeaders: map[string]string{"Retry-After": "45"},
			respBody:    `{"error":"locked","code":"locked","attempts_left":0,"retry_after":45,"internal":"drop"}`,
		}
		p, _ := newLoginTestProxy(t, stub)

		req := httptest.NewRequest(http.MethodPost, "/api/team/rana/register", strings.NewReader(`{"code":"000000"}`))
		req.SetPathValue("id", "rana")
		req.Header.Set("X-Reviewer-Token", "admin-tok")
		rec := httptest.NewRecorder()
		p.TeamRegister(rec, req)

		if rec.Code != http.StatusTooManyRequests {
			t.Fatalf("status = %d, want 429", rec.Code)
		}
		if rec.Header().Get("Retry-After") != "45" {
			t.Errorf("Retry-After = %q, want 45", rec.Header().Get("Retry-After"))
		}
		want := `{"error":"locked","code":"locked","attempts_left":0,"retry_after":45}`
		if rec.Body.String() != want {
			t.Errorf("body = %s, want %s", rec.Body.String(), want)
		}
	})

	t.Run("requires reviewer token and valid code", func(t *testing.T) {
		stub := &loginStub{status: http.StatusOK}
		p, _ := newLoginTestProxy(t, stub)

		reqNoTok := httptest.NewRequest(http.MethodPost, "/api/team/rana/register", strings.NewReader(`{"code":"123456"}`))
		reqNoTok.SetPathValue("id", "rana")
		recNoTok := httptest.NewRecorder()
		p.TeamRegister(recNoTok, reqNoTok)
		if recNoTok.Code != http.StatusUnauthorized {
			t.Errorf("missing token = %d, want 401", recNoTok.Code)
		}

		reqEmpty := httptest.NewRequest(http.MethodPost, "/api/team/rana/register", strings.NewReader(`{"code":"  "}`))
		reqEmpty.SetPathValue("id", "rana")
		reqEmpty.Header.Set("X-Reviewer-Token", "admin-tok")
		recEmpty := httptest.NewRecorder()
		p.TeamRegister(recEmpty, reqEmpty)
		if recEmpty.Code != http.StatusBadRequest {
			t.Errorf("empty code = %d, want 400", recEmpty.Code)
		}
		if stub.calls != 0 {
			t.Errorf("invalid register requests reached upstream %d times", stub.calls)
		}
	})

	t.Run("authenticated register keeps reviewer refusal codes unchanged", func(t *testing.T) {
		for _, code := range []string{"reviewer_token_expired", "reviewer_stopped"} {
			stub := &loginStub{
				status:      http.StatusUnauthorized,
				contentType: "application/json",
				respBody:    `{"error":"unauthorized","code":"` + code + `"}`,
			}
			p, _ := newLoginTestProxy(t, stub)
			req := httptest.NewRequest(http.MethodPost, "/api/team/rana/register", strings.NewReader(`{"code":"123456"}`))
			req.SetPathValue("id", "rana")
			req.Header.Set("X-Reviewer-Token", "admin-tok")
			rec := httptest.NewRecorder()
			p.TeamRegister(rec, req)

			want := `{"error":"unauthorized","code":"` + code + `"}`
			if rec.Body.String() != want {
				t.Errorf("TeamRegister body = %s, want %s", rec.Body.String(), want)
			}
		}
	})
}

func TestLoginLogs_NeverLeakSecrets(t *testing.T) {
	var buf bytes.Buffer
	prev := log.Writer()
	log.SetOutput(&buf)
	defer log.SetOutput(prev)

	const (
		secretCode    = "CODE-SECRET-998877"
		secretToken   = "TOKEN-SECRET-AABBCC"
		secretTicket  = "TICKET-SECRET-DDEEFF"
		secretSession = "SESSION-SECRET-112233"
	)

	stub := &loginStub{
		handleCustom: func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/admin/login":
				_, _ = w.Write([]byte(`{"token_only":false}`))
			case "/admin/login/code":
				_, _ = w.Write([]byte(`{"ticket":"` + secretTicket + `","expires_in":180}`))
			case "/admin/login/token":
				if r.Header.Get("X-Reviewer-Token") == "wrong" {
					w.WriteHeader(http.StatusUnauthorized)
					_, _ = w.Write([]byte(`{"error":"wrong","code":"wrong_token","attempts_left":2}`))
					return
				}
				_, _ = w.Write([]byte(`{"token":"` + secretSession + `","expires_in":43200}`))
			case "/admin/logout":
				_, _ = w.Write([]byte(`{"status":"ok"}`))
			}
		},
	}
	p, _ := newLoginTestProxy(t, stub)

	// Full sign-in flow: config -> code -> refusal -> token -> logout.
	p.Login(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/login", nil))

	codeRec := httptest.NewRecorder()
	p.LoginCode(codeRec, httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(`{"code":"`+secretCode+`"}`)))
	tktCookie := findCookie(codeRec.Result().Cookies(), gate.TicketCookie)
	if tktCookie == nil {
		t.Fatal("expected ticket cookie from LoginCode")
	}

	refusalReq := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"wrong"}`))
	refusalReq.AddCookie(tktCookie)
	p.LoginToken(httptest.NewRecorder(), refusalReq)

	tokReq := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"`+secretToken+`"}`))
	tokReq.AddCookie(tktCookie)
	tokRec := httptest.NewRecorder()
	p.LoginToken(tokRec, tokReq)
	gateCookie := findCookie(tokRec.Result().Cookies(), gate.GateCookie)
	devCookie := findCookie(tokRec.Result().Cookies(), gate.DeviceCookie)
	if gateCookie == nil || devCookie == nil {
		t.Fatal("expected gate and device cookies from LoginToken")
	}

	logoutReq := httptest.NewRequest(http.MethodPost, "/api/logout", nil)
	logoutReq.Header.Set("X-Reviewer-Token", secretSession)
	logoutReq.AddCookie(gateCookie)
	p.Logout(httptest.NewRecorder(), logoutReq)

	// Also exercise transport errors on every sign-in/logout path so error logs are checked.
	dead := httptest.NewServer(http.NotFoundHandler())
	deadURL := dead.URL
	dead.Close()
	pDead := New("internal-login-secret", deadURL, nil)

	pDead.LoginCode(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/api/login/code", strings.NewReader(`{"code":"`+secretCode+`"}`)))

	deadTokReq := httptest.NewRequest(http.MethodPost, "/api/login/token", strings.NewReader(`{"token":"`+secretToken+`"}`))
	deadTokReq.AddCookie(tktCookie)
	deadTokReq.AddCookie(devCookie)
	pDead.LoginToken(httptest.NewRecorder(), deadTokReq)

	deadLogoutReq := httptest.NewRequest(http.MethodPost, "/api/logout", nil)
	deadLogoutReq.Header.Set("X-Reviewer-Token", secretSession)
	pDead.Logout(httptest.NewRecorder(), deadLogoutReq)

	logs := buf.String()
	if !strings.Contains(logs, "upstream") {
		t.Fatalf("expected transport error logs to be captured, got %q", logs)
	}
	for _, secret := range []string{
		secretCode,
		secretToken,
		secretTicket,
		secretSession,
		gateCookie.Value,
		devCookie.Value,
		"internal-login-secret",
	} {
		if strings.Contains(logs, secret) {
			t.Errorf("log output leaked %q:\n%s", secret, logs)
		}
	}
}
