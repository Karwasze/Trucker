-- Training days with a second session, a bitmask like goals.weekdays (bit 0
-- = Monday). Goals saved before have none.
ALTER TABLE goals ADD COLUMN double_days INTEGER NOT NULL DEFAULT 0;

-- When in the day a session is done, 'morning' or 'afternoon', on a day of
-- two sessions; NULL on a day of one, as every session planned before.
ALTER TABLE planned_sessions ADD COLUMN time_of_day TEXT;
