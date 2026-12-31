#!/bin/bash
# Uploads the game over encrypted FTP. Asks for the passwords and stores them nowhere on this computer.
# FTP_HOST=... FTP_USER=... FTP_DIR=... DB_NAME=... DB_USER=... BASE_URL=... bash tools/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${FTP_HOST:?}" "${FTP_USER:?}" "${FTP_DIR:?}" "${DB_NAME:?}" "${DB_USER:?}" "${BASE_URL:?}"
node tools/stamp.mjs
read -rsp "FTP password: " ftp_pass; echo
read -rsp "Database password (empty keeps config.php on the server): " db_pass; echo

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
php_text() { printf '%s' "$1" | sed "s/[\\\\']/\\\\&/g"; }
curl_text() { printf '%s' "$1" | sed 's/[\\"]/\\&/g'; }
entry() { printf 'upload-file = "%s"\nurl = "ftp://%s/%s/%s"\n' "$1" "$FTP_HOST" "$FTP_DIR" "$2"; }

{
  printf 'user = "%s:%s"\nssl-reqd\nftp-create-dirs\nfail-early\nconnect-timeout = 20\nsilent\nshow-error\n' "$(curl_text "$FTP_USER")" "$(curl_text "$ftp_pass")"
  entry .htaccess .htaccess
  if [ -n "$db_pass" ]; then
    printf "<?php\nreturn ['db_host' => 'localhost', 'db_name' => '%s', 'db_user' => '%s', 'db_pass' => '%s', 'base_url' => '%s'];\n" \
      "$(php_text "$DB_NAME")" "$(php_text "$DB_USER")" "$(php_text "$db_pass")" "$(php_text "$BASE_URL")" > "$tmp/config.php"
    entry "$tmp/config.php" config.php
  fi
  for f in server/*.php js/*.js vendor/* style.css LICENSE save.php preview.php tracks.php lap.php og-image.png favicon.svg favicon-32x32.png apple-touch-icon.png index.html index.php; do entry "$f" "$f"; done
} | curl --config -

echo "Uploaded. The game answers: $(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL")"
