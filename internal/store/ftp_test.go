package store

import (
	"strings"
	"testing"
)

func TestFTP_ByDate(t *testing.T) {
	s := newTestStore(t)
	if f, err := s.FTP("2026-10-20"); err != nil || f != nil {
		t.Fatalf("expected no FTP before any is set, got %+v, %v", f, err)
	}
	if _, err := s.SetFTP("2026-10-10", 240); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetFTP("2026-10-20", 250); err != nil {
		t.Fatal(err)
	}

	for date, want := range map[string]float64{
		// Unlike heart rate zones, rides before the first FTP have none.
		"2026-10-01": 0,
		"2026-10-15": 240,
		"2026-10-20": 250,
		"2026-11-01": 250,
	} {
		f, err := s.FTP(date)
		if err != nil {
			t.Fatal(err)
		}
		if got := 0.0; f != nil {
			got = f.Watts
			if got != want {
				t.Errorf("%s: got %v W, want %v", date, got, want)
			}
		} else if want != 0 {
			t.Errorf("%s: got no FTP, want %v", date, want)
		}
	}
}

func TestSetFTP_OnlyRecordsChanges(t *testing.T) {
	s := newTestStore(t)
	if _, err := s.SetFTP("2026-10-10", 240); err != nil {
		t.Fatal(err)
	}
	// The same FTP later adds nothing; a new one on the same day replaces it.
	if f, err := s.SetFTP("2026-10-12", 240); err != nil || f.Date != "2026-10-10" {
		t.Fatalf("expected the FTP of 2026-10-10 kept, got %+v, %v", f, err)
	}
	if f, err := s.SetFTP("2026-10-10", 245); err != nil || f.Date != "2026-10-10" || f.Watts != 245 {
		t.Fatalf("expected 245 W from 2026-10-10, got %+v, %v", f, err)
	}
	all, err := s.allFTPs()
	if err != nil || len(all) != 1 {
		t.Errorf("expected one FTP, got %+v, %v", all, err)
	}
}

func TestDescribeRidePower(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"Easy ride 40 km · zone 2", "Easy ride 40 km · 134–180 W (56–75% FTP)"},
		{"Recovery ride 20 km · zone 1", "Recovery ride 20 km · below 132 W (< 55% FTP)"},
		{"Tempo ride 30 km: the middle half in zone 3", "Tempo ride 30 km: the middle half at 211–226 W (88–94% FTP)"},
		{"Intervals 4×8 min in zone 4, 4 min easy · 40 km in all",
			"Intervals 4×8 min at 218–252 W (91–105% FTP), 4 min easy · 40 km in all"},
		{"Long ride 80 km · zone 2, with 25 km in zone 3 in the middle",
			"Long ride 80 km · 134–180 W (56–75% FTP), with 25 km at 211–226 W (88–94% FTP) in the middle"},
		{"Race: ride 90 km", "Race: ride 90 km"},
	} {
		if got := describeRidePower(c.in, 240); got != c.want {
			t.Errorf("%q:\n got %q\nwant %q", c.in, got, c.want)
		}
	}
}

func TestGoalSessions_DescribeRidesByFTP(t *testing.T) {
	s := newTestStore(t)
	g := newGoal()
	g.Name, g.BikeM = "Tri", fp(40000)
	g = mustCreateGoal(t, s, g, "2026-10-19")

	rides := func() (before, after []PlannedSession) {
		for _, p := range sessionsOn(t, s, g.ID, "", "", "2026-10-19") {
			switch {
			case p.Activity == ActivityRunning && strings.Contains(p.Description, " W "):
				t.Errorf("expected runs to keep zones, got %q", p.Description)
			case p.Activity != ActivityCycling || p.Kind == KindRace:
			case p.Date < "2026-11-01":
				before = append(before, p)
			default:
				after = append(after, p)
			}
		}
		if len(before) == 0 || len(after) == 0 {
			t.Fatal("expected rides before and after 2026-11-01")
		}
		return before, after
	}

	// Without an FTP rides go by heart rate zones.
	before, _ := rides()
	if !strings.Contains(before[0].Description, "zone") {
		t.Fatalf("expected a zone without FTP, got %q", before[0].Description)
	}

	// Rides from the FTP's date on go by power, earlier ones keep zones.
	if _, err := s.SetFTP("2026-11-01", 240); err != nil {
		t.Fatal(err)
	}
	before, after := rides()
	for _, p := range before {
		if strings.Contains(p.Description, "FTP") {
			t.Errorf("expected %s to keep zones, got %q", p.Date, p.Description)
		}
	}
	for _, p := range after {
		if strings.Contains(p.Description, "zone") || !strings.Contains(p.Description, "% FTP)") {
			t.Errorf("expected %s by power, got %q", p.Date, p.Description)
		}
	}

	// A new FTP updates the rides from it on.
	if _, err := s.SetFTP("2026-11-01", 300); err != nil {
		t.Fatal(err)
	}
	_, updated := rides()
	for i, p := range updated {
		if p.Description == after[i].Description {
			t.Errorf("expected %s updated to 300 W, got %q", p.Date, p.Description)
		}
	}
}
