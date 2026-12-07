package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"trucker/internal/store"
)

func TestAchievementsAPI_GET(t *testing.T) {
	h, s := newTestHandlers(t)
	metres := 5000.0
	if _, err := s.SaveCardioWorkouts([]store.CardioWorkout{{
		Date: "2026-03-10", StartedAt: "2026-03-10T07:00:00Z", Activity: store.ActivityRunning,
		DurationSeconds: 1440, DistanceM: &metres,
	}}); err != nil {
		t.Fatalf("failed to seed cardio: %v", err)
	}

	w := httptest.NewRecorder()
	h.AchievementsAPI(w, httptest.NewRequest("GET", "/api/achievements", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var achievements []store.Achievement
	if err := json.NewDecoder(w.Body).Decode(&achievements); err != nil {
		t.Fatal(err)
	}
	for _, a := range achievements {
		if a.ID != "pace-running-5000" {
			continue
		}
		if a.Best == nil || *a.Best != 1440 || a.Tiers[1].EarnedOn != "2026-03-10" || a.Tiers[2].EarnedOn != "" {
			t.Errorf("unexpected 5 km achievement %+v", a)
		}
		return
	}
	t.Errorf("no 5 km achievement in %+v", achievements)
}

func TestAchievementsAPI_MethodNotAllowed(t *testing.T) {
	h, _ := newTestHandlers(t)
	w := httptest.NewRecorder()
	h.AchievementsAPI(w, httptest.NewRequest("POST", "/api/achievements", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("expected 405, got %d", w.Code)
	}
}

func TestLifetimeStatsAPI_GET(t *testing.T) {
	h, s := newTestHandlers(t)
	seedWorkout(t, s, "2026-03-02", []store.Exercise{{Name: "Squat", Sets: []store.Set{{Weight: 100, Reps: 5}}}})

	w := httptest.NewRecorder()
	h.LifetimeStatsAPI(w, httptest.NewRequest("GET", "/api/achievements/stats?date=2026-06-01", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var stats store.LifetimeStats
	if err := json.NewDecoder(w.Body).Decode(&stats); err != nil {
		t.Fatal(err)
	}
	if stats.Totals.LiftingWorkouts != 1 || stats.Level.XP != 100 || len(stats.Records) != 1 {
		t.Errorf("unexpected stats %+v", stats)
	}
}

func TestLifetimeStatsAPI_BadDateAndMethod(t *testing.T) {
	h, _ := newTestHandlers(t)
	w := httptest.NewRecorder()
	h.LifetimeStatsAPI(w, httptest.NewRequest("GET", "/api/achievements/stats?date=soon", nil))
	if w.Code != http.StatusBadRequest {
		t.Errorf("expected 400 for a bad date, got %d", w.Code)
	}
	w = httptest.NewRecorder()
	h.LifetimeStatsAPI(w, httptest.NewRequest("POST", "/api/achievements/stats", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("expected 405, got %d", w.Code)
	}
}
