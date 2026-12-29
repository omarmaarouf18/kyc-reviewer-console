// Package gate signs and verifies the browser cookies that guard access to
// the console's UI assets and API routes.
package gate

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	// GateCookie opens the console's files and API routes.
	GateCookie = "__Host-gate"
	// DeviceCookie identifies a browser that has signed in before.
	DeviceCookie = "__Host-device"
	// TicketCookie carries the short-lived ticket between sign-in steps.
	TicketCookie = "__Host-ticket"

	gateTTL   = 12 * time.Hour
	deviceTTL = 90 * 24 * time.Hour
	ticketTTL = 5 * time.Minute

	gateKeyLabel   = "console-gate-v1"
	deviceKeyLabel = "console-device-v1"

	maxTicketLen       = 256
	maxSignedCookieLen = 512
	idHexLen           = 32
)

var (
	// ErrInvalidTicket is returned when a ticket cannot be stored in a cookie.
	ErrInvalidTicket = errors.New("gate: invalid ticket")

	b64 = base64.RawURLEncoding.Strict()
)

// Gate issues and checks the three sign-in cookies.
type Gate struct {
	gateKey   []byte
	deviceKey []byte
	now       func() time.Time
}

// New builds a Gate keyed from internalToken. An empty token panics so a gate
// can never run with a predictable key.
func New(internalToken string) *Gate {
	return NewWithClock(internalToken, time.Now)
}

// NewWithClock builds a Gate using the given clock (defaults to time.Now).
func NewWithClock(internalToken string, now func() time.Time) *Gate {
	if internalToken == "" {
		panic("gate: empty internal token")
	}
	if now == nil {
		now = time.Now
	}
	return &Gate{
		gateKey:   deriveKey(internalToken, gateKeyLabel),
		deviceKey: deriveKey(internalToken, deviceKeyLabel),
		now:       now,
	}
}

// Open sets a fresh signed gate cookie valid for 12 hours.
func (g *Gate) Open(w http.ResponseWriter) {
	g.writeSigned(w, GateCookie, g.gateKey, randomID(), gateTTL)
}

// IsOpen reports whether r carries a single valid, unexpired gate cookie.
func (g *Gate) IsOpen(r *http.Request) bool {
	_, ok := g.verify(r, GateCookie, g.gateKey)
	return ok
}

// Close clears the gate cookie.
func (g *Gate) Close(w http.ResponseWriter) {
	clearCookie(w, GateCookie)
}

// RememberDevice keeps the id of a valid device cookie and renews its 90-day
// lifetime, or issues a new id when none is valid.
func (g *Gate) RememberDevice(w http.ResponseWriter, r *http.Request) {
	id := g.Device(r)
	if id == "" {
		id = randomID()
	}
	g.writeSigned(w, DeviceCookie, g.deviceKey, id, deviceTTL)
}

// Device returns the verified device id from r, or "" when missing or invalid.
func (g *Gate) Device(r *http.Request) string {
	id, ok := g.verify(r, DeviceCookie, g.deviceKey)
	if !ok {
		return ""
	}
	return id
}

// SetTicket stores ticket in the ticket cookie for at most 5 minutes.
func (g *Gate) SetTicket(w http.ResponseWriter, ticket string, ttl time.Duration) error {
	if !validTicket(ticket) {
		return ErrInvalidTicket
	}
	if ttl <= 0 || ttl > ticketTTL {
		ttl = ticketTTL
	}
	maxAge := int(ttl / time.Second)
	if maxAge < 1 {
		maxAge = 1
	}
	if maxAge > int(ticketTTL/time.Second) {
		maxAge = int(ticketTTL / time.Second)
	}
	setCookie(w, TicketCookie, ticket, maxAge)
	return nil
}

// Ticket returns the ticket cookie value from r, or "" when missing,
// duplicated, empty, or longer than 256 characters.
func (g *Gate) Ticket(r *http.Request) string {
	val, ok := singleCookie(r, TicketCookie)
	if !ok || !validTicket(val) {
		return ""
	}
	return val
}

// ClearTicket removes the ticket cookie.
func (g *Gate) ClearTicket(w http.ResponseWriter) {
	clearCookie(w, TicketCookie)
}

func (g *Gate) writeSigned(w http.ResponseWriter, name string, key []byte, id string, ttl time.Duration) {
	exp := g.now().Add(ttl).Unix()
	payload := []byte(id + ":" + strconv.FormatInt(exp, 10))
	sig := macSHA256(key, payload)
	val := b64.EncodeToString(payload) + "." + b64.EncodeToString(sig)
	setCookie(w, name, val, int(ttl/time.Second))
}

func (g *Gate) verify(r *http.Request, name string, key []byte) (string, bool) {
	raw, ok := singleCookie(r, name)
	if !ok || raw == "" || len(raw) > maxSignedCookieLen {
		return "", false
	}
	encPayload, encSig, ok := strings.Cut(raw, ".")
	if !ok || encPayload == "" || encSig == "" || strings.ContainsRune(encSig, '.') {
		return "", false
	}
	payload, err := b64.DecodeString(encPayload)
	if err != nil {
		return "", false
	}
	sig, err := b64.DecodeString(encSig)
	if err != nil || len(sig) != sha256.Size {
		return "", false
	}
	if !hmac.Equal(sig, macSHA256(key, payload)) {
		return "", false
	}
	id, expStr, ok := strings.Cut(string(payload), ":")
	if !ok || len(id) != idHexLen {
		return "", false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || g.now().Unix() >= exp {
		return "", false
	}
	return id, true
}

func singleCookie(r *http.Request, name string) (string, bool) {
	if r == nil {
		return "", false
	}
	cookies := r.CookiesNamed(name)
	if len(cookies) != 1 {
		return "", false
	}
	return cookies[0].Value, true
}

func validTicket(s string) bool {
	if s == "" || len(s) > maxTicketLen {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c <= 0x20 || c >= 0x7f || c == '"' || c == ';' || c == '\\' {
			return false
		}
	}
	return true
}

func setCookie(w http.ResponseWriter, name, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     name,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		Secure:   true,
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
	})
}

func clearCookie(w http.ResponseWriter, name string) {
	setCookie(w, name, "", -1)
}

func deriveKey(secret, label string) []byte {
	return macSHA256([]byte(secret), []byte(label))
}

func macSHA256(key, data []byte) []byte {
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write(data)
	return mac.Sum(nil)
}

func randomID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("gate: crypto/rand failed: " + err.Error())
	}
	return hex.EncodeToString(b[:])
}
