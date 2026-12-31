CREATE TABLE IF NOT EXISTS scribble_tracks (
  code CHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  track_hash BINARY(32) NOT NULL,
  track VARCHAR(800) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ip_hash BINARY(32) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (code),
  UNIQUE KEY uq_scribble_tracks_hash (track_hash),
  KEY ix_scribble_tracks_ip (ip_hash, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
