package handlers

import (
	"encoding/json"
	"log"
	"net/http"

	"trucker/internal/store"
)

// maxFTP is above any real FTP, to catch bad input.
const maxFTP = 2000

// FTPAPI serves the functional threshold power rides are described by. GET
// returns the FTP in effect on ?date= (null without any by then), or
// without a date every FTP, oldest first; PUT records {date, watts} as of
// the date and returns the FTP then.
func (h *Handlers) FTPAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	var ftp *store.FTP
	var err error
	switch r.Method {
	case "GET":
		date := r.URL.Query().Get("date")
		if !r.URL.Query().Has("date") {
			history, err := h.store.FTPHistory()
			if err != nil {
				http.Error(w, "Database error", http.StatusInternalServerError)
				log.Printf("Error loading FTP history: %v", err)
				return
			}
			json.NewEncoder(w).Encode(history)
			return
		}
		if !validDate(date) {
			http.Error(w, "Date must be YYYY-MM-DD", http.StatusBadRequest)
			return
		}
		ftp, err = h.store.FTP(date)
	case "PUT":
		var body store.FTP
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "Invalid JSON", http.StatusBadRequest)
			return
		}
		if !validDate(body.Date) {
			http.Error(w, "Date must be YYYY-MM-DD", http.StatusBadRequest)
			return
		}
		if body.Watts <= 0 || body.Watts > maxFTP {
			http.Error(w, "FTP must be between 1 and 2000 W", http.StatusBadRequest)
			return
		}
		ftp, err = h.store.SetFTP(body.Date, body.Watts)
	default:
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		log.Printf("Error with FTP: %v", err)
		return
	}
	json.NewEncoder(w).Encode(ftp)
}
