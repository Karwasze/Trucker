-- Functional threshold power (watts) from the date it took effect, so rides
-- are described in watts by the FTP of their day.
CREATE TABLE ftp_profiles (
    date TEXT PRIMARY KEY,
    watts REAL NOT NULL
);
