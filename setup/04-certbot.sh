#!/bin/bash
# 04-certbot.sh - Let's Encrypt certifikát cez Cloudflare DNS-01
# Spusti ako: bash 04-certbot.sh

set -e

echo "=== 04-certbot.sh: Certbot + Let's Encrypt ==="

# --- Premenné (z setup.sh alebo defaults) ---
DOMAIN="${CFG_DOMAIN:-radius.tvoja-domena.xyz}"
EMAIL="${CFG_EMAIL:-tvoj@email.com}"
CF_TOKEN="${CFG_CF_TOKEN:-CLOUDFLARE_API_TOKEN_SEM}"
PROJECT_DIR="${CFG_PROJECT_DIR:-/opt/wifi-manager}"

# --- Inštalácia Certbot ---
echo "[1/4] Inštalujem Certbot..."
sudo apt install -y certbot python3-certbot-dns-cloudflare
echo "Certbot nainštalovaný ✓"

# --- Cloudflare credentials ---
echo "[2/4] Vytváram Cloudflare credentials..."
sudo mkdir -p /etc/cloudflare
sudo tee /etc/cloudflare/credentials.ini > /dev/null <<EOF
dns_cloudflare_api_token = $CF_TOKEN
EOF
sudo chmod 600 /etc/cloudflare/credentials.ini
echo "Credentials uložené ✓"

# --- Vydaj certifikát ---
echo "[3/4] Vydávam certifikát pre $DOMAIN..."
sudo certbot certonly \
    --dns-cloudflare \
    --dns-cloudflare-credentials /etc/cloudflare/credentials.ini \
    --dns-cloudflare-propagation-seconds 30 \
    -d "$DOMAIN" \
    --email "$EMAIL" \
    --agree-tos \
    --non-interactive
echo "Certifikát vydaný ✓"

# --- Deploy hook pre FreeRADIUS (Docker) ---
# Hook needuplikujeme inline – symlinkujeme jediný udržiavaný scripts/deploy-cert-hook.sh.
# (Predchádzajúca inline verzia mala tri chyby: chmod na neexistujúci server.pem,
#  ktorý pri `set -e` zabil skript ešte pred reštartom; názov služby `radius`
#  namiesto `freeradius`; a odkaz na dev compose súbor.)
echo "[4/4] Inštalujem deploy hook..."
sudo mkdir -p /etc/letsencrypt/renewal-hooks/deploy
chmod +x "$PROJECT_DIR/scripts/deploy-cert-hook.sh"
sudo ln -sf "$PROJECT_DIR/scripts/deploy-cert-hook.sh" \
            /etc/letsencrypt/renewal-hooks/deploy/wifi-manager-radius.sh
echo "Deploy hook nainštalovaný ✓"

# --- Prvé skopírovanie certov ---
echo "Kopírujem certifikáty do projektu..."
mkdir -p "$PROJECT_DIR/certs"
sudo cp /etc/letsencrypt/live/$DOMAIN/fullchain.pem "$PROJECT_DIR/certs/server.crt"
sudo cp /etc/letsencrypt/live/$DOMAIN/privkey.pem  "$PROJECT_DIR/certs/server.key"
sudo chmod 644 "$PROJECT_DIR/certs/server.crt"
sudo chmod 640 "$PROJECT_DIR/certs/server.key"
echo "Certifikáty skopírované do $PROJECT_DIR/certs/ ✓"

# --- Test obnovy ---
echo "Testujem automatickú obnovu..."
sudo certbot renew --dry-run

echo ""
echo "Certifikáty sú v: /etc/letsencrypt/live/$DOMAIN/"
echo ""
echo "=== 04-certbot.sh HOTOVO ==="
echo "Pokračuj: bash 05-ssh-hardening.sh"
