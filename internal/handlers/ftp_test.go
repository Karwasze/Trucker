package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"trucker/internal/store"
)

func TestFTPAPI_PUTAndGET(t *testing.T) {
	h, _ := newTestHandlers(t)

	req := httptest.NewRequest("GET", "/api/ftp?date=2026-12-06", nil)
	w := httptest.NewRecorder()
	h.FTPAPI(w, req)
	if body := strings.TrimSpace(w.Body.String()); w.Code != http.StatusOK || body != "null" {
		t.Fatalf("expected null before any FTP, got %d %s", w.Code, body)
	}

	req = httptest.NewRequest("PUT", "/api/ftp", strings.NewReader(`{"date":"2026-12-06","watts":240}`))
	w = httptest.NewRecorder()
	h.FTPAPI(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	req = httptest.NewRequest("GET", "/api/ftp?date=2026-12-10", nil)
	w = httptest.NewRecorder()
	h.FTPAPI(w, req)
	var got store.FTP
	json.NewDecoder(w.Body).Decode(&got)
	if got.Date != "2026-12-06" || got.Watts != 240 {
		t.Errorf("unexpected FTP %+v", got)
	}
}

func TestFTPAPI_Invalid(t *testing.T) {
	h, _ := newTestHandlers(t)
	for _, body := range []string{
		`not json`,
		`{"date":"06/12/2026","watts":240}`,
		`{"date":"2026-12-06","watts":0}`,
		`{"date":"2026-12-06","watts":3000}`,
	} {
		req := httptest.NewRequest("PUT", "/api/ftp", strings.NewReader(body))
		w := httptest.NewRecorder()
		h.FTPAPI(w, req)
		if w.Code != http.StatusBadRequest {
			t.Errorf("%s: expected 400, got %d", body, w.Code)
		}
	}
	req := httptest.NewRequest("GET", "/api/ftp", nil)
	w := httptest.NewRecorder()
	h.FTPAPI(w, req)
	if w.Code != http.StatusBadRequest {
		t.Errorf("GET without date: expected 400, got %d", w.Code)
	}
}
