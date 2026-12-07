package store

import (
	"cmp"
	"slices"
	"time"
)

// XP earned for each thing done.
const (
	xpPerWorkout      = 100
	xpPerCardioMinute = 1
	xpPerRecord       = 150
	xpPerPerfectWeek  = 200
)

// tierXP is the XP for earning an achievement's tiers, easiest first; later
// tiers earn the last.
var tierXP = []int{250, 500, 1000, 2000}

// Keys of the XPSources.
const (
	XPWorkouts = "workouts"
	XPTiers    = "tiers"
	XPRecords  = "records"
	XPWeeks    = "weeks"
)

// levelTitles name every five levels: 1–4, 5–9 and so on, the last for
// every level after.
var levelTitles = []string{
	"Rookie Driver",
	"Road Tripper",
	"Long Hauler",
	"Iron Hauler",
	"Convoy Leader",
	"Big Rig Boss",
	"Road Legend",
}

// Kinds of PersonalRecord.
const (
	RecordLift     = "lift"
	RecordPace     = "pace"
	RecordDistance = "distance"
	RecordFTP      = "ftp"
)

// LifetimeStats sums up everything logged: the level it earns and the
// totals and records behind it.
type LifetimeStats struct {
	Level   PlayerLevel      `json:"level"`
	Totals  LifetimeTotals   `json:"totals"`
	Records []PersonalRecord `json:"records"`
}

// PlayerLevel is the level XP reaches: from LevelXP, where it starts, to
// NextLevelXP, where the next one does.
type PlayerLevel struct {
	Level       int        `json:"level"`
	Title       string     `json:"title"`
	XP          int        `json:"xp"`
	LevelXP     int        `json:"level_xp"`
	NextLevelXP int        `json:"next_level_xp"`
	Sources     []XPSource `json:"sources"`
}

// XPSource is the XP earned from Count of one thing: workouts (with a
// minute's worth more for every minute of cardio), achievement tiers,
// personal records beaten and weeks of a goal's plan done in full.
type XPSource struct {
	Key   string `json:"key"`
	Count int    `json:"count"`
	XP    int    `json:"xp"`
}

// LifetimeTotals adds up every workout logged since FirstDate.
type LifetimeTotals struct {
	Workouts        int     `json:"workouts"`
	LiftingWorkouts int     `json:"lifting_workouts"`
	CardioWorkouts  int     `json:"cardio_workouts"`
	ActiveDays      int     `json:"active_days"`
	CardioSeconds   float64 `json:"cardio_seconds"`
	TonnageKg       float64 `json:"tonnage_kg"`
	Sets            int     `json:"sets"`
	Reps            int     `json:"reps"`
	// Activities are the cardio totals per activity, most distance first.
	Activities []ActivityTotal `json:"activities"`
	FirstDate  string          `json:"first_date,omitempty"`
}

// ActivityTotal is the workouts of a cardio activity, the metres covered
// and the time taken.
type ActivityTotal struct {
	Activity  string  `json:"activity"`
	Workouts  int     `json:"workouts"`
	DistanceM float64 `json:"distance_m"`
	Seconds   float64 `json:"seconds"`
}

// PersonalRecord is a best: the estimated 1RM (kg) of a lift, the time (s)
// over a pace achievement's distance, the longest distance (m) of an
// activity, or the highest FTP (W). WorkoutID is a lifting workout for
// lifts and a cardio workout for pace and distance.
type PersonalRecord struct {
	Kind      string  `json:"kind"`
	Title     string  `json:"title"`
	Activity  string  `json:"activity,omitempty"`
	Distance  float64 `json:"distance_m,omitempty"`
	Value     float64 `json:"value"`
	Date      string  `json:"date"`
	WorkoutID int     `json:"workout_id,omitempty"`
}

// LifetimeStats works out the totals, records and level as of today
// (YYYY-MM-DD), which judges the weeks of goals' plans.
func (s *Store) LifetimeStats(today string) (LifetimeStats, error) {
	achievements, err := s.ListAchievements()
	if err != nil {
		return LifetimeStats{}, err
	}
	sets, err := s.setsBetween("", "9999-12-31")
	if err != nil {
		return LifetimeStats{}, err
	}
	cardio, err := s.ListCardioWorkouts("")
	if err != nil {
		return LifetimeStats{}, err
	}
	ftps, err := s.allFTPs()
	if err != nil {
		return LifetimeStats{}, err
	}
	lifting, err := s.liftingDates()
	if err != nil {
		return LifetimeStats{}, err
	}
	weeks, err := s.perfectGoalWeeks(today)
	if err != nil {
		return LifetimeStats{}, err
	}

	totals := lifetimeTotals(lifting, sets, cardio)
	lifts, liftPRs := liftRecords(sets)
	records := append(append([]PersonalRecord{}, lifts...), achievementRecords(achievements)...)
	if ftp := highestFTP(ftps); ftp != nil {
		records = append(records, *ftp)
	}

	tiers, tiersXP, prs := 0, 0, liftPRs
	for _, a := range achievements {
		for i, tier := range a.Tiers {
			if tier.EarnedOn != "" {
				tiers++
				tiersXP += tierXP[min(i, len(tierXP)-1)]
			}
		}
		if a.Category == AchievementPace || a.Category == AchievementDistance {
			prs += a.improvements
		}
	}
	sources := []XPSource{
		{XPWorkouts, totals.Workouts, totals.Workouts*xpPerWorkout + int(totals.CardioSeconds/60)*xpPerCardioMinute},
		{XPTiers, tiers, tiersXP},
		{XPRecords, prs, prs * xpPerRecord},
		{XPWeeks, weeks, weeks * xpPerPerfectWeek},
	}
	xp := 0
	for _, source := range sources {
		xp += source.XP
	}
	level := levelFor(xp)
	level.Sources = sources
	return LifetimeStats{Level: level, Totals: totals, Records: records}, nil
}

// levelXP is the XP level starts at: 500 for level 2, and each level after
// takes 250 more than the one before.
func levelXP(level int) int {
	n := level - 1
	return 500*n + 125*n*(n-1)
}

// levelFor is the level xp reaches.
func levelFor(xp int) PlayerLevel {
	level := 1
	for levelXP(level+1) <= xp {
		level++
	}
	return PlayerLevel{
		Level:       level,
		Title:       levelTitles[min(level/5, len(levelTitles)-1)],
		XP:          xp,
		LevelXP:     levelXP(level),
		NextLevelXP: levelXP(level + 1),
	}
}

// liftingDates are the dates of the lifting workouts, one per workout.
func (s *Store) liftingDates() ([]string, error) {
	rows, err := s.db.Query(`SELECT date FROM workouts ORDER BY date`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var dates []string
	for rows.Next() {
		var date string
		if err := rows.Scan(&date); err != nil {
			return nil, err
		}
		dates = append(dates, date)
	}
	return dates, rows.Err()
}

func lifetimeTotals(lifting []string, sets []insightSet, cardio []CardioWorkout) LifetimeTotals {
	t := LifetimeTotals{
		LiftingWorkouts: len(lifting),
		CardioWorkouts:  len(cardio),
		Workouts:        len(lifting) + len(cardio),
		Activities:      []ActivityTotal{},
	}
	days := make(map[string]bool)
	for _, date := range lifting {
		days[date] = true
	}
	for _, set := range sets {
		t.Sets++
		t.Reps += set.Reps
		t.TonnageKg += set.Weight * float64(set.Reps)
	}
	t.TonnageKg = round(t.TonnageKg, 1)
	index := make(map[string]int)
	for _, w := range cardio {
		days[w.Date] = true
		t.CardioSeconds += w.DurationSeconds
		i, ok := index[w.Activity]
		if !ok {
			i = len(t.Activities)
			index[w.Activity] = i
			t.Activities = append(t.Activities, ActivityTotal{Activity: w.Activity})
		}
		a := &t.Activities[i]
		a.Workouts++
		a.DistanceM += deref(w.DistanceM)
		a.Seconds += w.DurationSeconds
	}
	slices.SortStableFunc(t.Activities, func(a, b ActivityTotal) int {
		return cmp.Compare(b.DistanceM, a.DistanceM)
	})
	t.ActiveDays = len(days)
	for date := range days {
		if t.FirstDate == "" || date < t.FirstDate {
			t.FirstDate = date
		}
	}
	return t
}

// liftRecords are the best estimated 1RM of each lift, highest first, and
// the times one was beaten (once per workout at most).
func liftRecords(sets []insightSet) ([]PersonalRecord, int) {
	var records []PersonalRecord
	index := make(map[string]int)
	lastPR := make(map[string]int)
	prs := 0
	for _, set := range sets {
		oneRM := round(estimated1RM(set.Set), 1)
		if oneRM <= 0 {
			continue
		}
		i, ok := index[set.exercise]
		if !ok {
			index[set.exercise] = len(records)
			records = append(records, PersonalRecord{
				Kind: RecordLift, Title: set.exercise, Value: oneRM, Date: set.date, WorkoutID: set.workoutID,
			})
			lastPR[set.exercise] = set.workoutID
			continue
		}
		r := &records[i]
		if oneRM <= r.Value {
			continue
		}
		// The first session sets a record rather than beating one.
		if r.WorkoutID != set.workoutID && lastPR[set.exercise] != set.workoutID {
			prs++
			lastPR[set.exercise] = set.workoutID
		}
		r.Value, r.Date, r.WorkoutID = oneRM, set.date, set.workoutID
	}
	slices.SortStableFunc(records, func(a, b PersonalRecord) int {
		return cmp.Compare(b.Value, a.Value)
	})
	return records, prs
}

// achievementRecords are the bests of the pace and distance achievements
// that have one.
func achievementRecords(achievements []Achievement) []PersonalRecord {
	var records []PersonalRecord
	for _, a := range achievements {
		if a.Best == nil {
			continue
		}
		var kind string
		switch a.Category {
		case AchievementPace:
			kind = RecordPace
		case AchievementDistance:
			kind = RecordDistance
		default:
			continue
		}
		records = append(records, PersonalRecord{
			Kind: kind, Title: a.Title, Activity: a.Activity, Distance: a.Distance,
			Value: *a.Best, Date: a.BestOn, WorkoutID: a.BestWorkoutID,
		})
	}
	return records
}

// highestFTP is the highest FTP set, the first time it was, or nil.
func highestFTP(ftps []FTP) *PersonalRecord {
	var best *PersonalRecord
	for _, f := range ftps {
		if best == nil || f.Watts > best.Value {
			best = &PersonalRecord{Kind: RecordFTP, Title: "FTP", Activity: ActivityCycling, Value: f.Watts, Date: f.Date}
		}
	}
	return best
}

// perfectGoalWeeks counts the weeks of every goal's plan done in full, as
// of today.
func (s *Store) perfectGoalWeeks(today string) (int, error) {
	goals, err := s.ListGoals()
	if err != nil {
		return 0, err
	}
	weeks := 0
	for _, g := range goals {
		sessions, err := s.GoalSessions(g.ID, "", today, today)
		if err != nil {
			return 0, err
		}
		weeks += perfectWeeks(sessions)
	}
	return weeks, nil
}

// perfectWeeks counts the Monday-to-Sunday weeks of sessions that are over
// with none of them missed.
func perfectWeeks(sessions []PlannedSession) int {
	spoilt := make(map[string]bool)
	for _, p := range sessions {
		date, err := time.Parse(dateLayout, p.Date)
		if err != nil || p.Verdict == nil {
			continue
		}
		key := weekStart(date).Format(dateLayout)
		done := p.Verdict.Status == VerdictMet || p.Verdict.Status == VerdictPartial
		spoilt[key] = spoilt[key] || !done
	}
	count := 0
	for _, s := range spoilt {
		if !s {
			count++
		}
	}
	return count
}
