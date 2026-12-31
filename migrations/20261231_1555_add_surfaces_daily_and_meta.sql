ALTER TABLE scribble_tracks
  ADD COLUMN title VARCHAR(40) NOT NULL DEFAULT '' AFTER code,
  ADD COLUMN surface VARCHAR(12) NOT NULL DEFAULT 'asphalt' AFTER track,
  ADD COLUMN length_m SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER surface,
  ADD COLUMN bridges_count TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER length_m;

CREATE TABLE IF NOT EXISTS scribble_daily (
  day_date DATE NOT NULL,
  track_code CHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (day_date),
  CONSTRAINT fk_scribble_daily_track FOREIGN KEY (track_code) REFERENCES scribble_tracks (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
