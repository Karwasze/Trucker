package store

import (
	"errors"
	"fmt"
	"testing"
)

func newGoal() Goal {
	return Goal{
		Name: "10k", RaceDate: "2027-01-10", RunM: fp(10000),
		Weekdays: []string{"monday", "wednesday", "friday", "sunday"}, LongDay: "sunday",
	}
}

func mustCreateGoal(t *testing.T, s *Store, g Goal, today string) Goal {
	t.Helper()
	created, _, err := s.CreateGoal(g, today)
	if err != nil {
		t.Fatalf("failed to create goal: %v", err)
	}
	return created
}

func sessionsOn(t *testing.T, s *Store, goalID int, from, to, today string) []PlannedSession {
	t.Helper()
	sessions, err := s.GoalSessions(goalID, from, to, today)
	if err != nil {
		t.Fatal(err)
	}
	return sessions
}

func TestCreateGoal_GeneratesPlanAndIsActive(t *testing.T) {
	s := newTestStore(t)
	first := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	second := mustCreateGoal(t, s, newGoal(), "2026-10-19")

	active, err := s.ActiveGoal()
	if err != nil || active == nil || active.ID != second.ID {
		t.Fatalf("expected the newest goal active, got %+v (%v)", active, err)
	}
	if got, _ := s.GetGoal(first.ID); got.Active {
		t.Error("expected the first goal deactivated")
	}
	if got, _ := s.GetGoal(second.ID); got.StartDate != "2026-10-19" || got.LongDay != "sunday" || len(got.Weekdays) != 4 {
		t.Errorf("unexpected goal %+v", got)
	}

	sessions := sessionsOn(t, s, second.ID, "", "", "2026-10-19")
	if len(sessions) == 0 || sessions[len(sessions)-1].Kind != KindRace {
		t.Fatalf("expected a plan ending in the race, got %d sessions", len(sessions))
	}
	if sessions[0].Verdict == nil || sessions[0].Verdict.Status != VerdictPending {
		t.Errorf("expected today's session pending, got %+v", sessions[0].Verdict)
	}
	if sessions[1].Verdict.Status != VerdictPending {
		t.Errorf("expected a future session pending, got %+v", sessions[1].Verdict)
	}
}

func TestImportFillsSessionAndAdaptsNextWeek(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]

	run := cardioRun("a", "2026-10-19", deref(monday.TargetDistanceM)/1000)
	run.PlannedSessionID = &monday.ID
	if _, err := s.SaveCardioWorkouts([]CardioWorkout{run}); err != nil {
		t.Fatal(err)
	}
	if err := s.AdaptActiveGoal("2026-10-19"); err != nil {
		t.Fatal(err)
	}

	filled := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]
	if filled.ID != monday.ID || filled.Workout == nil || filled.Workout.Samples != nil {
		t.Fatalf("expected the session filled by the run, without samples, got %+v", filled)
	}
	if filled.Verdict.Status != VerdictMet {
		t.Errorf("expected met, got %+v", filled.Verdict)
	}

	// Sessions from next week on were regenerated, this week's kept.
	thisWeek := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-25", "2026-10-19")
	if len(thisWeek) != 4 {
		t.Errorf("expected this week's 4 sessions kept, got %d", len(thisWeek))
	}
	nextWeek := sessionsOn(t, s, g.ID, "2026-10-26", "2026-11-01", "2026-10-19")
	if len(nextWeek) != 4 {
		t.Errorf("expected next week's 4 sessions regenerated, got %d", len(nextWeek))
	}
}

func TestImportIntoUnknownSessionFails(t *testing.T) {
	s := newTestStore(t)
	run := cardioRun("a", "2026-10-19", 5)
	run.PlannedSessionID = ptrInt(999)
	if _, err := s.SaveCardioWorkouts([]CardioWorkout{run}); !errors.Is(err, ErrSessionNotFound) {
		t.Errorf("expected ErrSessionNotFound, got %v", err)
	}
	if all, _ := s.ListCardioWorkouts(""); len(all) != 0 {
		t.Errorf("expected nothing saved, got %+v", all)
	}
}

func TestImportIntoSessionOfAnotherActivityFails(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]
	// A ride can't fill a run, even alongside a run that's saved fine.
	ride := cardioRun("ride", "2026-10-19", 30)
	ride.Activity = ActivityCycling
	ride.PlannedSessionID = &monday.ID
	if _, err := s.SaveCardioWorkouts([]CardioWorkout{cardioRun("run", "2026-10-19", 5), ride}); !errors.Is(err, ErrActivityMismatch) {
		t.Errorf("expected ErrActivityMismatch, got %v", err)
	}
	if all, _ := s.ListCardioWorkouts(""); len(all) != 0 {
		t.Errorf("expected nothing saved, got %+v", all)
	}
	if got := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]; got.CardioWorkoutID != nil {
		t.Errorf("expected the session left empty, got %+v", got)
	}

	// An indoor run fills it like an outdoor one.
	treadmill := cardioRun("treadmill", "2026-10-19", 5)
	treadmill.Indoor = boolean(true)
	treadmill.PlannedSessionID = &monday.ID
	if _, err := s.SaveCardioWorkouts([]CardioWorkout{treadmill}); err != nil {
		t.Errorf("expected an indoor run to fill a run, got %v", err)
	}
}

func TestMatchSession_OtherActivityFails(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]
	swim := cardioRun("swim", "2026-10-19", 2)
	swim.Activity = ActivitySwimming
	saved, err := s.SaveCardioWorkouts([]CardioWorkout{swim})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.MatchSession(monday.ID, &saved[0].ID, "2026-10-19"); !errors.Is(err, ErrActivityMismatch) {
		t.Errorf("expected ErrActivityMismatch, got %v", err)
	}
	if got := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]; got.CardioWorkoutID != nil {
		t.Errorf("expected the session left empty, got %+v", got)
	}
}

func TestMatchSession(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	week := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-25", "2026-10-21")
	saved, err := s.SaveCardioWorkouts([]CardioWorkout{cardioRun("a", "2026-10-21", 4)})
	if err != nil {
		t.Fatal(err)
	}
	id := saved[0].ID

	// Matched to Monday, then moved to Wednesday.
	if err := s.MatchSession(week[0].ID, &id, "2026-10-21"); err != nil {
		t.Fatal(err)
	}
	if err := s.MatchSession(week[1].ID, &id, "2026-10-21"); err != nil {
		t.Fatal(err)
	}
	week = sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-25", "2026-10-21")
	if week[0].CardioWorkoutID != nil || week[0].Verdict.Status != VerdictPending {
		t.Errorf("expected Monday empty and still pending this week, got %+v", week[0])
	}
	if week[1].CardioWorkoutID == nil || *week[1].CardioWorkoutID != id {
		t.Errorf("expected Wednesday filled, got %+v", week[1])
	}

	if err := s.MatchSession(week[1].ID, nil, "2026-10-21"); err != nil {
		t.Fatal(err)
	}
	if got := sessionsOn(t, s, g.ID, "2026-10-21", "2026-10-21", "2026-10-21")[0]; got.CardioWorkoutID != nil {
		t.Errorf("expected Wednesday emptied, got %+v", got)
	}

	if err := s.MatchSession(999, &id, "2026-10-21"); !errors.Is(err, ErrSessionNotFound) {
		t.Errorf("expected ErrSessionNotFound, got %v", err)
	}
	if err := s.MatchSession(week[1].ID, ptrInt(999), "2026-10-21"); !errors.Is(err, ErrCardioWorkoutNotFound) {
		t.Errorf("expected ErrCardioWorkoutNotFound, got %v", err)
	}
}

func TestDeleteCardioWorkout_EmptiesSession(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]
	run := cardioRun("a", "2026-10-19", 4)
	run.PlannedSessionID = &monday.ID
	saved, err := s.SaveCardioWorkouts([]CardioWorkout{run})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := s.DeleteCardioWorkout(saved[0].ID); err != nil {
		t.Fatal(err)
	}
	if got := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]; got.CardioWorkoutID != nil {
		t.Errorf("expected the session emptied, got %+v", got)
	}
}

// fillWeek fills a week's sessions with runs of share of their distance at
// the top of their pace range.
func fillWeek(t *testing.T, s *Store, goalID int, monday, sunday string, share float64) {
	t.Helper()
	for i, session := range sessionsOn(t, s, goalID, monday, sunday, sunday) {
		run := cardioRun(fmt.Sprint(monday, i), session.Date, deref(session.TargetDistanceM)*share/1000)
		run.PlannedSessionID = &session.ID
		if _, err := s.SaveCardioWorkouts([]CardioWorkout{run}); err != nil {
			t.Fatal(err)
		}
	}
}

func weekDistance(t *testing.T, s *Store, goalID int, monday, sunday string) float64 {
	t.Helper()
	total := 0.0
	for _, session := range sessionsOn(t, s, goalID, monday, sunday, monday) {
		total += deref(session.TargetDistanceM)
	}
	return total
}

func TestAdapt_HoldsVolumeAfterShortWeek(t *testing.T) {
	plan := func(share float64) float64 {
		s := newTestStore(t)
		// Started the Monday before, so week 2 (Oct 26) has a full week 1
		// before it.
		g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
		fillWeek(t, s, g.ID, "2026-10-19", "2026-10-25", share)
		// During week 2, adapting week 3 from week 2's level, judged on
		// week 1.
		if err := s.AdaptActiveGoal("2026-10-27"); err != nil {
			t.Fatal(err)
		}
		return weekDistance(t, s, g.ID, "2026-11-02", "2026-11-08") / weekDistance(t, s, g.ID, "2026-10-26", "2026-11-01")
	}

	if grown := plan(1); grown < 1.05 {
		t.Errorf("expected next week to grow after a full week, got ×%.2f", grown)
	}
	if held := plan(0.5); held > 1.05 {
		t.Errorf("expected next week held after a week at half the distance, got ×%.2f", held)
	}
}

func TestUpdateGoal_KeepsFilledSessions(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]
	run := cardioRun("a", "2026-10-19", 4)
	run.PlannedSessionID = &monday.ID
	if _, err := s.SaveCardioWorkouts([]CardioWorkout{run}); err != nil {
		t.Fatal(err)
	}

	g.Weekdays = []string{"monday", "tuesday", "thursday", "saturday"}
	g.LongDay = "saturday"
	if _, _, err := s.UpdateGoal(g, "2026-10-19"); err != nil {
		t.Fatal(err)
	}
	sessions := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-25", "2026-10-19")
	var dates []string
	for _, session := range sessions {
		dates = append(dates, session.Date)
	}
	if len(sessions) != 4 || sessions[0].ID != monday.ID || dates[3] != "2026-10-24" {
		t.Errorf("expected the filled Monday kept and the rest moved, got %v", dates)
	}
}

func TestDeleteGoal(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	if found, err := s.DeleteGoal(g.ID); err != nil || !found {
		t.Fatalf("expected the goal deleted, got %v %v", found, err)
	}
	if active, _ := s.ActiveGoal(); active != nil {
		t.Errorf("expected no active goal, got %+v", active)
	}
	if sessions := sessionsOn(t, s, g.ID, "", "", "2026-10-19"); len(sessions) != 0 {
		t.Errorf("expected the plan deleted, got %d sessions", len(sessions))
	}
}

func TestValidateGoal(t *testing.T) {
	valid := newGoal()
	if err := ValidateGoal(valid, "2026-10-19"); err != nil {
		t.Fatalf("expected valid, got %v", err)
	}
	valid.SwimM, valid.DoubleDays = fp(750), []string{"monday", "friday"}
	if err := ValidateGoal(valid, "2026-10-19"); err != nil {
		t.Fatalf("expected double days valid for two sports, got %v", err)
	}
	for name, change := range map[string]func(*Goal){
		"no name":                 func(g *Goal) { g.Name = "" },
		"race in the past":        func(g *Goal) { g.RaceDate = "2026-10-01" },
		"bad date":                func(g *Goal) { g.RaceDate = "Jan 10" },
		"no legs":                 func(g *Goal) { g.RunM = nil },
		"negative leg":            func(g *Goal) { g.SwimM = fp(-1) },
		"no days":                 func(g *Goal) { g.Weekdays = nil },
		"long day not a day":      func(g *Goal) { g.LongDay = "saturday" },
		"unknown day":             func(g *Goal) { g.Weekdays = append(g.Weekdays, "funday") },
		"double day of one sport": func(g *Goal) { g.DoubleDays = []string{"monday"} },
		"double day not a day": func(g *Goal) {
			g.SwimM = fp(750)
			g.DoubleDays = []string{"tuesday"}
		},
		"double long day": func(g *Goal) {
			g.SwimM = fp(750)
			g.DoubleDays = []string{"sunday"}
		},
		"unknown double day": func(g *Goal) {
			g.SwimM = fp(750)
			g.DoubleDays = []string{"funday"}
		},
	} {
		g := newGoal()
		change(&g)
		if err := ValidateGoal(g, "2026-10-19"); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestSetCardioDistance_JudgesSessionByIt(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	monday := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-19")[0]

	// A treadmill run Health has no distance for, whose samples only carry
	// heart rate.
	run := cardioRun("a", "2026-10-19", deref(monday.TargetDistanceM)/1000)
	run.DistanceM = nil
	run.Samples = []CardioSample{{T: 0, D: 0}, {T: 10, D: 0, HR: float(120)}}
	run.PlannedSessionID = &monday.ID
	saved, err := s.SaveCardioWorkouts([]CardioWorkout{run})
	if err != nil {
		t.Fatal(err)
	}
	before := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-20")[0]
	for _, c := range before.Verdict.Checks {
		if c.Name == "Distance" {
			t.Fatalf("expected no distance check without a distance, got %+v", c)
		}
	}

	// Half the target entered by hand misses the session.
	if _, err := s.SetCardioDistance(saved[0].ID, deref(monday.TargetDistanceM)/2, false); err != nil {
		t.Fatal(err)
	}
	after := sessionsOn(t, s, g.ID, "2026-10-19", "2026-10-19", "2026-10-20")[0]
	if after.Verdict.Status != VerdictMissed || len(after.Verdict.Checks) == 0 || after.Verdict.Checks[0].Name != "Distance" {
		t.Errorf("expected missed on distance, got %+v", after.Verdict)
	}
}

func TestCreateGoal_KeepsTempoBlocks(t *testing.T) {
	s := newTestStore(t)
	seedCardio(t, s, cardioRun("a", "2026-10-18", 10))
	// One run a week carries a tempo block in build.
	g := newGoal()
	g.Weekdays = []string{"sunday"}
	g = mustCreateGoal(t, s, g, "2026-10-19")

	var block *TempoBlock
	for _, session := range sessionsOn(t, s, g.ID, "", "", "2026-10-19") {
		if session.TempoBlock != nil {
			block = session.TempoBlock
			break
		}
	}
	if block == nil {
		t.Fatal("expected a session with a tempo block")
	}
	if block.DistanceM <= 0 {
		t.Errorf("expected the block's distance kept, got %+v", block)
	}
}

// tempoWorkout runs 10 easy minutes each side of 25 minutes at 5:00/km and
// a heart rate.
func tempoWorkout(hr float64) *CardioWorkout {
	return synthetic(ActivityRunning,
		stretch{600, pace(400), 130}, stretch{1500, pace(300), hr}, stretch{600, pace(400), 130})
}

func TestAdapt_HeartRateNeverChangesThePlan(t *testing.T) {
	// The quality sessions in the next week, after filling the first two
	// tempo runs with workouts at hr through the middle.
	nextQuality := func(hr float64) int {
		s := newTestStore(t)
		if _, err := s.SetHeartRateProfile("2026-10-01", 185, 55); err != nil {
			t.Fatal(err)
		}
		g := mustCreateGoal(t, s, newGoal(), "2026-10-19")
		var tempos []PlannedSession
		for _, session := range sessionsOn(t, s, g.ID, "", "", "2026-10-19") {
			if session.Kind == KindTempo && len(tempos) < 2 {
				tempos = append(tempos, session)
			}
		}
		if len(tempos) < 2 {
			t.Fatalf("expected two tempo runs, got %d", len(tempos))
		}
		for i, session := range tempos {
			w := tempoWorkout(hr)
			w.Date, w.StartedAt, w.SourceUUID = session.Date, session.Date+"T07:00:00Z", text(fmt.Sprint("tempo", i))
			w.DistanceM = session.TargetDistanceM
			w.PlannedSessionID = &session.ID
			if _, err := s.SaveCardioWorkouts([]CardioWorkout{*w}); err != nil {
				t.Fatal(err)
			}
		}
		today := day(tempos[1].Date).AddDate(0, 0, 1)
		if err := s.AdaptActiveGoal(today.Format(dateLayout)); err != nil {
			t.Fatal(err)
		}
		monday := mondayOf(today).AddDate(0, 0, 7)
		n := 0
		for _, session := range sessionsOn(t, s, g.ID, monday.Format(dateLayout), monday.AddDate(0, 0, 6).Format(dateLayout), today.Format(dateLayout)) {
			if session.Kind == KindTempo || session.Kind == KindIntervals {
				n++
			}
		}
		return n
	}

	// Zones are a suggestion: tempo runs well below zone 3 change nothing.
	inZone, below := nextQuality(152), nextQuality(120)
	if inZone == 0 || below != inZone {
		t.Errorf("expected next week's quality sessions alike, got %d in zone and %d below", inZone, below)
	}
}

func countRows(t *testing.T, s *Store, table string) int {
	t.Helper()
	var n int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestPreviewGoal_NewGoalShowsWholePlanAndSavesNothing(t *testing.T) {
	s := newTestStore(t)
	active := mustCreateGoal(t, s, newGoal(), "2026-10-19")
	goals, sessions := countRows(t, s, "goals"), countRows(t, s, "planned_sessions")

	preview, err := s.PreviewGoal(halfTriDoubles(), "2026-10-19")
	if err != nil {
		t.Fatal(err)
	}
	if countRows(t, s, "goals") != goals || countRows(t, s, "planned_sessions") != sessions {
		t.Error("expected the preview to save nothing")
	}
	if got, _ := s.ActiveGoal(); got == nil || got.ID != active.ID {
		t.Errorf("expected the active goal kept, got %+v", got)
	}

	if len(preview.Weeks) == 0 || preview.Warnings == nil {
		t.Fatalf("expected every week of the plan and warnings, got %+v", preview)
	}
	first := preview.Weeks[0]
	if first.Monday != "2026-10-19" || first.Phase != PhaseBase || first.Before != 0 || first.After != 7 ||
		len(first.Added) != 7 || len(first.Removed) != 0 {
		t.Errorf("expected the first week's seven sessions added, got %+v", first)
	}
	if last := preview.Weeks[len(preview.Weeks)-1]; last.Phase != PhaseRace {
		t.Errorf("expected the plan to end in race week, got %+v", last)
	}
}

func TestPreviewGoal_EditShowsChangedWeeks(t *testing.T) {
	s := newTestStore(t)
	single := halfTriDoubles()
	single.DoubleDays = nil
	g := mustCreateGoal(t, s, single, "2026-10-19")
	before := sessionsOn(t, s, g.ID, "", "", "2026-10-19")

	// Unchanged, nothing changes.
	preview, err := s.PreviewGoal(g, "2026-10-19")
	if err != nil {
		t.Fatal(err)
	}
	if len(preview.Weeks) != 0 {
		t.Errorf("expected no changes, got %+v", preview.Weeks)
	}

	// Doubles add sessions to every training week.
	g.DoubleDays = []string{"tuesday", "thursday"}
	preview, err = s.PreviewGoal(g, "2026-10-19")
	if err != nil {
		t.Fatal(err)
	}
	if after := sessionsOn(t, s, g.ID, "", "", "2026-10-19"); len(after) != len(before) {
		t.Errorf("expected the preview to save nothing, got %d sessions, not %d", len(after), len(before))
	}
	if got, _ := s.GetGoal(g.ID); len(got.DoubleDays) != 0 {
		t.Errorf("expected the goal unchanged, got %+v", got)
	}
	if len(preview.Weeks) == 0 {
		t.Fatal("expected changed weeks")
	}
	first := preview.Weeks[0]
	if first.Monday != "2026-10-19" || first.Before != 5 || first.After != 7 || len(first.Added) == 0 {
		t.Errorf("expected the first week to go from 5 to 7 sessions, got %+v", first)
	}
	if len(first.Added)-len(first.Removed) != 2 {
		t.Errorf("expected two sessions more, got %d added and %d removed", len(first.Added), len(first.Removed))
	}
	for _, w := range preview.Weeks {
		if len(w.Added) == 0 && len(w.Removed) == 0 {
			t.Errorf("expected only changed weeks, got %+v", w)
		}
	}

	g.ID = 999
	if _, err := s.PreviewGoal(g, "2026-10-19"); !errors.Is(err, ErrGoalNotFound) {
		t.Errorf("expected ErrGoalNotFound, got %v", err)
	}
}

func TestUpdateGoal_SavesDoubleDays(t *testing.T) {
	s := newTestStore(t)
	g := mustCreateGoal(t, s, halfTriDoubles(), "2026-10-19")
	if got, _ := s.GetGoal(g.ID); fmt.Sprint(got.DoubleDays) != "[tuesday thursday]" {
		t.Errorf("expected the double days saved, got %v", got.DoubleDays)
	}
	tuesday := sessionsOn(t, s, g.ID, "2026-10-20", "2026-10-20", "2026-10-19")
	if len(tuesday) != 2 || tuesday[0].TimeOfDay != TimeMorning || tuesday[1].TimeOfDay != TimeAfternoon {
		t.Errorf("expected a morning and an afternoon session on Tuesday, got %+v", tuesday)
	}

	g.DoubleDays = nil
	if _, _, err := s.UpdateGoal(g, "2026-10-19"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.GetGoal(g.ID); len(got.DoubleDays) != 0 {
		t.Errorf("expected the double days cleared, got %v", got.DoubleDays)
	}
	if tuesday := sessionsOn(t, s, g.ID, "2026-10-20", "2026-10-20", "2026-10-19"); len(tuesday) != 1 || tuesday[0].TimeOfDay != "" {
		t.Errorf("expected one session on Tuesday, got %+v", tuesday)
	}
}
