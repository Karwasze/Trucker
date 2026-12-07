package store

import "testing"

func lifetimeStats(t *testing.T, s *Store, today string) LifetimeStats {
	t.Helper()
	stats, err := s.LifetimeStats(today)
	if err != nil {
		t.Fatalf("LifetimeStats: %v", err)
	}
	return stats
}

func TestLevelFor(t *testing.T) {
	for _, tc := range []struct {
		xp, level, from, next int
		title                 string
	}{
		{0, 1, 0, 500, "Rookie Driver"},
		{499, 1, 0, 500, "Rookie Driver"},
		{500, 2, 500, 1250, "Rookie Driver"},
		{1250, 3, 1250, 2250, "Rookie Driver"},
		// Level 5: 4 × 500 + 125 × 4 × 3.
		{3500, 5, 3500, 5000, "Road Tripper"},
	} {
		got := levelFor(tc.xp)
		if got.Level != tc.level || got.LevelXP != tc.from || got.NextLevelXP != tc.next || got.Title != tc.title {
			t.Errorf("levelFor(%d) = %+v, want level %d (%d–%d) %q", tc.xp, got, tc.level, tc.from, tc.next, tc.title)
		}
	}
	if got := levelFor(10_000_000); got.Title != levelTitles[len(levelTitles)-1] {
		t.Errorf("expected the last title at the top, got %q", got.Title)
	}
}

func TestLifetimeStats_NothingLogged(t *testing.T) {
	stats := lifetimeStats(t, newTestStore(t), "2026-06-01")
	if stats.Level.Level != 1 || stats.Level.XP != 0 {
		t.Errorf("expected level 1 without XP, got %+v", stats.Level)
	}
	if stats.Totals.Workouts != 0 || len(stats.Records) != 0 {
		t.Errorf("expected nothing totalled, got %+v", stats)
	}
	if stats.Records == nil || stats.Totals.Activities == nil {
		t.Error("expected empty lists rather than null")
	}
}

func TestLifetimeStats_Totals(t *testing.T) {
	s := newTestStore(t)
	seedWorkout(t, s, "2026-03-02", []Exercise{
		{Name: "Squat", Sets: sets(3, 100, 5)},
		{Name: "Bench Press", Sets: sets(2, 60, 10)},
	})
	seedCardio(t, s,
		cardio(ActivityRunning, "2026-03-02", 5000, 1500),
		cardio(ActivityRunning, "2026-03-04", 10000, 3000),
		cardio(ActivityCycling, "2026-03-05", 40000, 4800),
	)
	totals := lifetimeStats(t, s, "2026-06-01").Totals
	if totals.Workouts != 4 || totals.LiftingWorkouts != 1 || totals.CardioWorkouts != 3 {
		t.Errorf("expected 1 lifting and 3 cardio workouts, got %+v", totals)
	}
	if totals.ActiveDays != 3 || totals.FirstDate != "2026-03-02" {
		t.Errorf("expected 3 days from 2026-03-02, got %+v", totals)
	}
	if totals.TonnageKg != 2700 || totals.Sets != 5 || totals.Reps != 35 {
		t.Errorf("expected 2700 kg over 5 sets of 35 reps, got %+v", totals)
	}
	if totals.CardioSeconds != 9300 {
		t.Errorf("expected 9300 s of cardio, got %v", totals.CardioSeconds)
	}
	// Most distance first.
	if len(totals.Activities) != 2 || totals.Activities[0].Activity != ActivityCycling ||
		totals.Activities[1] != (ActivityTotal{ActivityRunning, 2, 15000, 4500}) {
		t.Errorf("unexpected activities %+v", totals.Activities)
	}
}

func TestLifetimeStats_Records(t *testing.T) {
	s := newTestStore(t)
	seedWorkout(t, s, "2026-03-02", []Exercise{{Name: "Squat", Sets: sets(1, 100, 1)}})
	id := seedWorkout(t, s, "2026-03-09", []Exercise{{Name: "Squat", Sets: sets(1, 110, 1)}})
	seedWorkout(t, s, "2026-03-16", []Exercise{{Name: "Squat", Sets: sets(1, 105, 1)}})
	seedCardio(t, s, cardio(ActivityRunning, "2026-03-03", 5000, 1500))
	if _, err := s.SetFTP("2026-01-01", 250); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetFTP("2026-02-01", 240); err != nil {
		t.Fatal(err)
	}

	stats := lifetimeStats(t, s, "2026-06-01")
	byKind := map[string][]PersonalRecord{}
	for _, r := range stats.Records {
		byKind[r.Kind] = append(byKind[r.Kind], r)
	}
	if lifts := byKind[RecordLift]; len(lifts) != 1 || lifts[0].Value != 110 || lifts[0].Date != "2026-03-09" || lifts[0].WorkoutID != id {
		t.Errorf("expected a 110 kg squat on 2026-03-09, got %+v", lifts)
	}
	if paces := byKind[RecordPace]; len(paces) != 1 || paces[0].Value != 1500 || paces[0].Title != "5 km run" {
		t.Errorf("expected a 25:00 5 km, got %+v", paces)
	}
	if distances := byKind[RecordDistance]; len(distances) != 1 || distances[0].Value != 5000 {
		t.Errorf("expected a 5 km longest run, got %+v", distances)
	}
	if ftp := byKind[RecordFTP]; len(ftp) != 1 || ftp[0].Value != 250 || ftp[0].Date != "2026-01-01" {
		t.Errorf("expected the highest FTP, 250 W, got %+v", ftp)
	}
}

func TestLifetimeStats_XP(t *testing.T) {
	s := newTestStore(t)
	// Two squat PRs after the first session; 1 t lifted earns nothing.
	seedWorkout(t, s, "2026-03-02", []Exercise{{Name: "Squat", Sets: sets(1, 100, 1)}})
	seedWorkout(t, s, "2026-03-09", []Exercise{{Name: "Squat", Sets: sets(1, 110, 1)}})
	seedWorkout(t, s, "2026-03-16", []Exercise{{Name: "Squat", Sets: sets(1, 120, 1)}})
	// 30 minutes: a 5 km under 30:00 (bronze) and the 5 km distance (bronze).
	seedCardio(t, s, cardio(ActivityRunning, "2026-03-03", 5000, 1790))

	level := lifetimeStats(t, s, "2026-06-01").Level
	want := map[string]XPSource{
		XPWorkouts: {XPWorkouts, 4, 4*xpPerWorkout + 29},
		XPTiers:    {XPTiers, 2, 2 * tierXP[0]},
		XPRecords:  {XPRecords, 2, 2 * xpPerRecord},
		XPWeeks:    {XPWeeks, 0, 0},
	}
	total := 0
	for _, source := range level.Sources {
		if source != want[source.Key] {
			t.Errorf("expected %+v, got %+v", want[source.Key], source)
		}
		total += source.XP
	}
	if len(level.Sources) != len(want) || level.XP != total {
		t.Errorf("expected %d XP from %v, got %+v", total, want, level)
	}
}

func TestPerfectWeeks(t *testing.T) {
	session := func(date, status string) PlannedSession {
		return PlannedSession{Date: date, Verdict: &Verdict{Status: status}}
	}
	sessions := []PlannedSession{
		// Every session met or partly met: counts.
		session("2026-03-02", VerdictMet),
		session("2026-03-05", VerdictPartial),
		// A miss spoils the week.
		session("2026-03-09", VerdictMet),
		session("2026-03-12", VerdictMissed),
		// Counts.
		session("2026-03-16", VerdictMet),
		// Still going: not yet.
		session("2026-03-23", VerdictMet),
		session("2026-03-26", VerdictPending),
	}
	if got := perfectWeeks(sessions); got != 2 {
		t.Errorf("expected 2 perfect weeks, got %d", got)
	}
}
