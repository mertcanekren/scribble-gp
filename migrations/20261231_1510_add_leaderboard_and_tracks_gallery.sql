ALTER TABLE scribble_tracks
  ADD COLUMN creator_nick VARCHAR(24) NOT NULL DEFAULT '' AFTER track,
  ADD COLUMN best_ms INT UNSIGNED NULL DEFAULT NULL AFTER creator_nick,
  ADD COLUMN best_nick VARCHAR(24) NOT NULL DEFAULT '' AFTER best_ms,
  ADD COLUMN best_track VARCHAR(800) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL AFTER best_nick,
  ADD COLUMN laps_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER best_track,
  ADD KEY ix_scribble_tracks_created (created_at),
  ADD KEY ix_scribble_tracks_popular (laps_count, created_at);

CREATE TABLE IF NOT EXISTS scribble_laps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  track_code CHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  nick VARCHAR(24) NOT NULL,
  lap_ms INT UNSIGNED NOT NULL,
  track VARCHAR(800) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ip_hash BINARY(32) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scribble_laps_track_nick (track_code, nick),
  KEY ix_scribble_laps_board (track_code, lap_ms, updated_at),
  KEY ix_scribble_laps_ip (ip_hash, updated_at),
  CONSTRAINT fk_scribble_laps_track FOREIGN KEY (track_code) REFERENCES scribble_tracks (code) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
