package store

import (
	"database/sql"
	"errors"
	"fmt"
	"math"
	"regexp"
)

// FTP is a functional threshold power in watts, in effect from Date
// (YYYY-MM-DD).
type FTP struct {
	Date  string  `json:"date"`
	Watts float64 `json:"watts"`
}

// ridePower is the share of FTP a ride is held at for each heart rate zone
// its sessions are planned in: Coggan's recovery, endurance and threshold,
// with sweet spot in place of tempo. A zero low end means "below" the high.
var ridePower = map[int][2]float64{
	1: {0, 0.55},
	2: {0.56, 0.75},
	3: {0.88, 0.94},
	4: {0.91, 1.05},
}

// SetFTP records the FTP as of date and returns the FTP in effect then. The
// same FTP as the one in effect adds nothing, and one on a date with an FTP
// replaces it.
func (s *Store) SetFTP(date string, watts float64) (*FTP, error) {
	current, err := ftpOn(s.db, date)
	if err != nil {
		return nil, err
	}
	if current != nil && current.Watts == watts {
		return current, nil
	}
	if _, err := s.db.Exec(`
		INSERT INTO ftp_profiles (date, watts) VALUES (?, ?)
		ON CONFLICT(date) DO UPDATE SET watts = excluded.watts
	`, date, watts); err != nil {
		return nil, err
	}
	return ftpOn(s.db, date)
}

// FTP returns the FTP in effect on date (YYYY-MM-DD), the latest on or
// before it, or nil without any by then.
func (s *Store) FTP(date string) (*FTP, error) {
	return ftpOn(s.db, date)
}

func ftpOn(q querier, date string) (*FTP, error) {
	var f FTP
	err := q.QueryRow(`SELECT date, watts FROM ftp_profiles WHERE date <= ? ORDER BY date DESC LIMIT 1`, date).
		Scan(&f.Date, &f.Watts)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &f, nil
}

// FTPHistory returns every FTP, oldest first, empty without any.
func (s *Store) FTPHistory() ([]FTP, error) {
	all, err := s.allFTPs()
	if all == nil && err == nil {
		all = []FTP{}
	}
	return all, err
}

// allFTPs returns every FTP, oldest first.
func (s *Store) allFTPs() ([]FTP, error) {
	rows, err := s.db.Query(`SELECT date, watts FROM ftp_profiles ORDER BY date`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var all []FTP
	for rows.Next() {
		var f FTP
		if err := rows.Scan(&f.Date, &f.Watts); err != nil {
			return nil, err
		}
		all = append(all, f)
	}
	return all, rows.Err()
}

// wattsOn picks the FTP in effect on date from all (oldest first), or 0
// before the first.
func wattsOn(all []FTP, date string) float64 {
	watts := 0.0
	for _, f := range all {
		if f.Date <= date {
			watts = f.Watts
		}
	}
	return watts
}

// describeRides writes the targets of the sessions' rides in watts, by the
// FTP in effect on each ride's day. Rides before the first FTP keep their
// heart rate zones, as the plan stores them.
func describeRides(sessions []PlannedSession, all []FTP) {
	for i := range sessions {
		if sessions[i].Activity != ActivityCycling {
			continue
		}
		if ftp := wattsOn(all, sessions[i].Date); ftp > 0 {
			sessions[i].Description = describeRidePower(sessions[i].Description, ftp)
		}
	}
}

var zoneTarget = regexp.MustCompile(`(in )?zone (\d)`)

// describeRidePower replaces the heart rate zones in a ride's description
// with power at ftp, e.g. "· zone 2" with "· 134–180 W (56–75% FTP)" and
// "in zone 4" with "at 218–252 W (91–105% FTP)".
func describeRidePower(description string, ftp float64) string {
	return zoneTarget.ReplaceAllStringFunc(description, func(match string) string {
		m := zoneTarget.FindStringSubmatch(match)
		share, ok := ridePower[int(m[2][0]-'0')]
		if !ok {
			return match
		}
		watts := func(f float64) int { return int(math.Round(f * ftp)) }
		pct := func(f float64) int { return int(math.Round(f * 100)) }
		if share[0] == 0 {
			return fmt.Sprintf("below %d W (< %d%% FTP)", watts(share[1]), pct(share[1]))
		}
		power := fmt.Sprintf("%d–%d W (%d–%d%% FTP)", watts(share[0]), watts(share[1]), pct(share[0]), pct(share[1]))
		if m[1] != "" {
			return "at " + power
		}
		return power
	})
}
