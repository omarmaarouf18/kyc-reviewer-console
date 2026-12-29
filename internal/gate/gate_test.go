package gate

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestNew_EmptyTokenPanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("expected New(\"\") to panic")
		}
	}()
	New("")
}

func reqWithCookies(cookies ...*http.Cookie) *http.Request {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	return req
}

func flipChar(s string, idx int) string {
	b := []byte(s)
	if b[idx] == 'A' {
		b[idx] = 'B'
	} else {
		b[idx] = 'A'
	}
	return string(b)
}

func TestGateCookie_RoundTripAndExpiry(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	g := New("secret-internal-token")
	g.now = func() time.Time { return now }

	rec := httptest.NewRecorder()
	g.Open(rec)
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("got %d cookies, want 1", len(cookies))
	}
	c := cookies[0]
	assertCookieAttrs(t, c, GateCookie, int(gateTTL/time.Second))

	if !g.IsOpen(reqWithCookies(c)) {
		t.Fatal("fresh gate cookie should be open")
	}

	// Just before 12h is still valid.
	now = now.Add(gateTTL - time.Second)
	if !g.IsOpen(reqWithCookies(c)) {
		t.Fatal("gate cookie 1s before expiry should still be open")
	}

	// At 12h it is expired regardless of client MaxAge.
	now = now.Add(time.Second)
	if g.IsOpen(reqWithCookies(c)) {
		t.Fatal("expired gate cookie must be rejected")
	}

	// Close clears the cookie with matching strict attributes.
	closeRec := httptest.NewRecorder()
	g.Close(closeRec)
	closed := closeRec.Result().Cookies()
	if len(closed) != 1 {
		t.Fatalf("Close set %d cookies, want 1", len(closed))
	}
	assertCookieAttrs(t, closed[0], GateCookie, -1)
	if closed[0].Value != "" {
		t.Errorf("closed cookie value = %q, want empty", closed[0].Value)
	}
}

func TestDeviceCookie_RoundTripRenewalAndExpiry(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	g := New("secret-internal-token")
	g.now = func() time.Time { return now }

	// First visit creates a new 32-hex device id.
	rec1 := httptest.NewRecorder()
	g.RememberDevice(rec1, httptest.NewRequest(http.MethodPost, "/", nil))
	c1 := rec1.Result().Cookies()[0]
	assertCookieAttrs(t, c1, DeviceCookie, int(deviceTTL/time.Second))

	id1 := g.Device(reqWithCookies(c1))
	if len(id1) != idHexLen {
		t.Fatalf("device id = %q (len %d), want %d hex chars", id1, len(id1), idHexLen)
	}

	// Renewing after 60 days keeps the same id and extends expiry by 90 days.
	now = now.Add(60 * 24 * time.Hour)
	rec2 := httptest.NewRecorder()
	g.RememberDevice(rec2, reqWithCookies(c1))
	c2 := rec2.Result().Cookies()[0]
	assertCookieAttrs(t, c2, DeviceCookie, int(deviceTTL/time.Second))

	if id2 := g.Device(reqWithCookies(c2)); id2 != id1 {
		t.Fatalf("renewed device id = %q, want %q", id2, id1)
	}

	// After 40 more days (100 days from c1), c1 is expired but c2 is still valid.
	now = now.Add(40 * 24 * time.Hour)
	if got := g.Device(reqWithCookies(c1)); got != "" {
		t.Errorf("expired c1 returned device %q, want empty", got)
	}
	if got := g.Device(reqWithCookies(c2)); got != id1 {
		t.Errorf("renewed c2 returned device %q, want %q", got, id1)
	}

	// Remembering an expired device cookie issues a fresh id.
	rec3 := httptest.NewRecorder()
	g.RememberDevice(rec3, reqWithCookies(c1))
	c3 := rec3.Result().Cookies()[0]
	if id3 := g.Device(reqWithCookies(c3)); id3 == "" || id3 == id1 {
		t.Errorf("expired device should get a new id, got %q (old %q)", id3, id1)
	}
}

func TestTicketCookie_RoundTripLimitsAndAttrs(t *testing.T) {
	g := New("secret-internal-token")

	// Normal ticket under 5 minutes preserves its lifetime.
	rec := httptest.NewRecorder()
	if err := g.SetTicket(rec, "tkt-abc-123", 2*time.Minute); err != nil {
		t.Fatalf("SetTicket failed: %v", err)
	}
	c := rec.Result().Cookies()[0]
	assertCookieAttrs(t, c, TicketCookie, 120)
	if got := g.Ticket(reqWithCookies(c)); got != "tkt-abc-123" {
		t.Errorf("Ticket = %q, want tkt-abc-123", got)
	}

	// Lifetime above 5 minutes is capped at 5 minutes.
	recCap := httptest.NewRecorder()
	if err := g.SetTicket(recCap, "tkt-cap", 10*time.Minute); err != nil {
		t.Fatalf("SetTicket cap failed: %v", err)
	}
	assertCookieAttrs(t, recCap.Result().Cookies()[0], TicketCookie, 300)

	// Exactly 256 characters is allowed; 257 and empty are refused.
	exact256 := strings.Repeat("a", 256)
	rec256 := httptest.NewRecorder()
	if err := g.SetTicket(rec256, exact256, time.Minute); err != nil {
		t.Fatalf("256-char ticket should succeed: %v", err)
	}
	if got := g.Ticket(reqWithCookies(rec256.Result().Cookies()[0])); got != exact256 {
		t.Errorf("256-char ticket round-trip failed")
	}

	for _, bad := range []string{"", strings.Repeat("a", 257)} {
		recBad := httptest.NewRecorder()
		if err := g.SetTicket(recBad, bad, time.Minute); err == nil {
			t.Errorf("SetTicket(%d chars) should fail", len(bad))
		}
		if len(recBad.Result().Cookies()) != 0 {
			t.Errorf("SetTicket(%d chars) must not write a cookie", len(bad))
		}
		if got := g.Ticket(reqWithCookies(&http.Cookie{Name: TicketCookie, Value: bad})); got != "" {
			t.Errorf("Ticket(%d chars) = %q, want empty", len(bad), got)
		}
	}

	// Duplicate ticket cookies are rejected.
	dupReq := reqWithCookies(
		&http.Cookie{Name: TicketCookie, Value: "tkt-1"},
		&http.Cookie{Name: TicketCookie, Value: "tkt-2"},
	)
	if got := g.Ticket(dupReq); got != "" {
		t.Errorf("duplicate ticket cookies returned %q, want empty", got)
	}

	// ClearTicket removes the cookie with strict attributes.
	clearRec := httptest.NewRecorder()
	g.ClearTicket(clearRec)
	cleared := clearRec.Result().Cookies()
	if len(cleared) != 1 {
		t.Fatalf("ClearTicket set %d cookies, want 1", len(cleared))
	}
	assertCookieAttrs(t, cleared[0], TicketCookie, -1)
}

func TestSignedCookies_TamperingCrossUseWrongKeyAndMalformed(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	g := New("secret-internal-token")
	g.now = func() time.Time { return now }

	gateRec := httptest.NewRecorder()
	g.Open(gateRec)
	gateVal := gateRec.Result().Cookies()[0].Value

	devRec := httptest.NewRecorder()
	g.RememberDevice(devRec, httptest.NewRequest(http.MethodPost, "/", nil))
	devVal := devRec.Result().Cookies()[0].Value

	// One flipped character in payload (start, middle, end) and in signature (start, middle, end).
	dot := strings.IndexByte(gateVal, '.')
	if dot <= 0 {
		t.Fatalf("unexpected cookie shape %q", gateVal)
	}
	for _, idx := range []int{0, dot / 2, dot - 1, dot + 1, (dot + len(gateVal)) / 2, len(gateVal) - 1} {
		tampered := flipChar(gateVal, idx)
		if g.IsOpen(reqWithCookies(&http.Cookie{Name: GateCookie, Value: tampered})) {
			t.Errorf("gate cookie with flipped char at %d must be rejected", idx)
		}
	}

	devDot := strings.IndexByte(devVal, '.')
	for _, idx := range []int{0, devDot - 1, devDot + 1, len(devVal) - 1} {
		tampered := flipChar(devVal, idx)
		if got := g.Device(reqWithCookies(&http.Cookie{Name: DeviceCookie, Value: tampered})); got != "" {
			t.Errorf("device cookie with flipped char at %d must be rejected, got %q", idx, got)
		}
	}

	// Cross-cookie substitution must fail because keys are derived with different labels.
	if g.IsOpen(reqWithCookies(&http.Cookie{Name: GateCookie, Value: devVal})) {
		t.Error("device cookie value must not open the gate")
	}
	if got := g.Device(reqWithCookies(&http.Cookie{Name: DeviceCookie, Value: gateVal})); got != "" {
		t.Errorf("gate cookie value must not pass as device, got %q", got)
	}

	// Cookie signed with a different internal token must fail.
	other := New("different-internal-token")
	other.now = func() time.Time { return now }
	otherRec := httptest.NewRecorder()
	other.Open(otherRec)
	if g.IsOpen(reqWithCookies(otherRec.Result().Cookies()[0])) {
		t.Error("gate cookie from another internal token must be rejected")
	}
	otherDevRec := httptest.NewRecorder()
	other.RememberDevice(otherDevRec, httptest.NewRequest(http.MethodPost, "/", nil))
	if got := g.Device(reqWithCookies(otherDevRec.Result().Cookies()[0])); got != "" {
		t.Errorf("device cookie from another internal token must be rejected, got %q", got)
	}

	// Duplicate cookies of the same name must be rejected even if both are valid.
	dupGate := reqWithCookies(
		&http.Cookie{Name: GateCookie, Value: gateVal},
		&http.Cookie{Name: GateCookie, Value: gateVal},
	)
	if g.IsOpen(dupGate) {
		t.Error("duplicate gate cookies must be rejected")
	}
	dupDev := reqWithCookies(
		&http.Cookie{Name: DeviceCookie, Value: devVal},
		&http.Cookie{Name: DeviceCookie, Value: devVal},
	)
	if got := g.Device(dupDev); got != "" {
		t.Errorf("duplicate device cookies must be rejected, got %q", got)
	}

	// Malformed, empty, dot-only, extra-dot, and oversized values never panic and are invalid.
	for _, bad := range []string{
		"",
		".",
		"..",
		"a.",
		".b",
		"not-a-signed-cookie",
		gateVal + ".extra",
		"!!!.!!!",
		strings.Repeat("a", 10000),
		strings.Repeat("a", 5000) + "." + strings.Repeat("b", 5000),
	} {
		if g.IsOpen(reqWithCookies(&http.Cookie{Name: GateCookie, Value: bad})) {
			t.Errorf("malformed gate value %q accepted", bad[:min(len(bad), 20)])
		}
		if got := g.Device(reqWithCookies(&http.Cookie{Name: DeviceCookie, Value: bad})); got != "" {
			t.Errorf("malformed device value %q accepted: %q", bad[:min(len(bad), 20)], got)
		}
	}
}

func assertCookieAttrs(t *testing.T, c *http.Cookie, wantName string, wantMaxAge int) {
	t.Helper()
	if c.Name != wantName {
		t.Errorf("Name = %q, want %q", c.Name, wantName)
	}
	if !c.HttpOnly {
		t.Errorf("%s: HttpOnly must be true", wantName)
	}
	if !c.Secure {
		t.Errorf("%s: Secure must be true", wantName)
	}
	if c.SameSite != http.SameSiteStrictMode {
		t.Errorf("%s: SameSite = %v, want Strict", wantName, c.SameSite)
	}
	if c.Path != "/" {
		t.Errorf("%s: Path = %q, want /", wantName, c.Path)
	}
	if c.Domain != "" {
		t.Errorf("%s: Domain = %q, want empty", wantName, c.Domain)
	}
	if c.MaxAge != wantMaxAge {
		t.Errorf("%s: MaxAge = %d, want %d", wantName, c.MaxAge, wantMaxAge)
	}
}
