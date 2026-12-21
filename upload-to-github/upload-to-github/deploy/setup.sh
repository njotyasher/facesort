#!/usr/bin/env bash
# FaceSort server setup. Runs once, automatically, when the Hetzner server is created
# (started by cloud-config.yaml). Safe to run again: it keeps your passcode and photos.
set -euo pipefail
APP=/opt/facesort
SETTINGS=/root/facesort-settings
cd "$APP"

log() { echo "[facesort] $*" | tee -a /root/facesort-setup.log; echo "[facesort] $*" > /dev/console 2>/dev/null || true; }

# ---- 1. settings ------------------------------------------------------------
OWNER_PASSCODE=""
[ -f "$SETTINGS" ] && . "$SETTINGS" || true
if [ -f .env ]; then                       # re-run: keep what we made last time
  . ./.env
  OWNER_PASSCODE="${FACESORT_OWNER_PASSCODE:-$OWNER_PASSCODE}"
fi
if [ -z "$OWNER_PASSCODE" ] || [[ "$OWNER_PASSCODE" == CHANGE-ME* ]] || [ "${#OWNER_PASSCODE}" -lt 10 ]; then
  OWNER_PASSCODE="$(set +o pipefail; LC_ALL=C tr -dc 'abcdefghjkmnpqrstuvwxyz23456789' </dev/urandom | head -c 16 | sed 's/.\{4\}/&-/g;s/-$//')"
  log "No usable owner passcode was given, so one was made for you."
fi
SECRET="${FACESORT_SECRET:-$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')}"

# ---- 2. this server's internet address -> free HTTPS name (no domain needed) --
IP="$(curl -fsS --max-time 5 http://169.254.169.254/hetzner/v1/metadata/public-ipv4 || true)"
[ -z "$IP" ] && IP="$(curl -4 -fsS --max-time 8 https://api.ipify.org || true)"
SITE="${FACESORT_SITE:-${IP//./-}.sslip.io}"

# ---- 3. where photos live: an attached Hetzner volume if there is one --------
VOL="$(ls -d /mnt/HC_Volume_* 2>/dev/null | head -1 || true)"
DATA_DIR="${FACESORT_DATA_DIR:-${VOL:-/opt}/facesort-data}"
mkdir -p "$DATA_DIR"
chown -R 10001:10001 "$DATA_DIR"
chmod 700 "$DATA_DIR"

clean() { local v="${1//\"/}"; [[ "$v" == Your\ * ]] && v=""; printf '%s' "$v"; }
umask 077
{
  printf 'FACESORT_OWNER_PASSCODE="%s"\n' "$(clean "$OWNER_PASSCODE")"
  printf 'FACESORT_SECRET="%s"\n' "$SECRET"
  printf 'FACESORT_SITE="%s"\n' "$SITE"
  printf 'FACESORT_PUBLIC_URL="https://%s"\n' "$SITE"
  printf 'FACESORT_DATA_DIR="%s"\n' "$DATA_DIR"
  printf 'FACESORT_RETENTION_DAYS="%s"\n' "${FACESORT_RETENTION_DAYS:-30}"
  printf 'FACESORT_PRIVACY_NAME="%s"\n' "$(clean "${FACESORT_PRIVACY_NAME:-${PRIVACY_NAME:-}}")"
  printf 'FACESORT_PRIVACY_CONTACT="%s"\n' "$(clean "${FACESORT_PRIVACY_CONTACT:-${PRIVACY_CONTACT:-}}")"
  printf 'FACESORT_SERVER_COUNTRY="%s"\n' "$(clean "${FACESORT_SERVER_COUNTRY:-${SERVER_COUNTRY:-}}")"
  printf 'FACESORT_PRIVACY_AUTHORITY="%s"\n' "$(clean "${FACESORT_PRIVACY_AUTHORITY:-${PRIVACY_AUTHORITY:-}}")"
  printf 'FACESORT_PRIVACY_DATE="%s"\n' "${FACESORT_PRIVACY_DATE:-$(date +"%-d %B %Y")}"
} > .env
chmod 600 .env
rm -f "$SETTINGS"                          # the passcode now lives only in .env

# ---- 4. firewall: only web (80/443) and SSH --------------------------------
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

# ---- 5. automatic security updates for the system ---------------------------
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true

# ---- 6. build and start (restarts by itself after reboots and resizes) ------
systemctl enable --now docker >/dev/null
docker compose up -d --build
install -m 755 deploy/update.sh /usr/local/bin/facesort-update

cat > /root/FACESORT-README.txt <<EOF
FaceSort is running.

  Address:          https://$SITE
  Owner passcode:   $OWNER_PASSCODE
  Photos are kept:  $DATA_DIR

Update FaceSort later:   facesort-update
See what it is doing:    cd $APP && docker compose logs -f facesort
EOF
chmod 600 /root/FACESORT-README.txt
log "READY: https://$SITE   owner passcode: $OWNER_PASSCODE"
