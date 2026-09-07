#!/bin/bash
# =============================================================================
# Jednorazová oprava obnovy Let's Encrypt certifikátu.
#
# Rieši stav, keď certifikát expiroval (30. 6. 2026) a certbot.timer zlyhával
# 2× denne z dvoch nezávislých príčin:
#
#   1. salezianipresov.xyz       → renewal config ukazoval na /opt/cloudflare.ini,
#                                  čo je cesta platná len vnútri certbot kontajnera
#                                  ("File not found" na hoste)
#   2. radius.salezianipresov.xyz → /etc/cloudflare/credentials.ini obsahoval
#                                  zrušený Cloudflare token ("9109 Invalid access token")
#
# Dôsledok: FreeRADIUS posielal pri PEAP expirovaný cert a zariadenia, ktoré si
# ho overujú, odmietali pripojenie ("Alert read:fatal:certificate expired").
#
# Použitie:
#   sudo bash scripts/fix-cert-renewal.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
CRED_DIR="/etc/cloudflare"
CRED_FILE="$CRED_DIR/credentials.ini"
SRC_CRED="$PROJECT_DIR/certbot/cloudflare.ini"
RENEWAL_DIR="/etc/letsencrypt/renewal"
HOOK_DIR="/etc/letsencrypt/renewal-hooks/deploy"
HOOK_SRC="$SCRIPT_DIR/deploy-cert-hook.sh"
STAMP="$(date +%Y%m%d-%H%M%S)"
PRIMARY_CERT="salezianipresov.xyz"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
ok()   { echo -e "${GREEN}✓${NC} $*"; }
warn() { echo -e "${YELLOW}!${NC} $*"; }
err()  { echo -e "${RED}✗${NC} $*"; exit 1; }
step() { echo -e "\n${YELLOW}──── $* ────${NC}"; }

[ "$EUID" -eq 0 ] || err "Spusti ako root: sudo bash scripts/fix-cert-renewal.sh"
[ -f "$SRC_CRED" ] || err "Chýba $SRC_CRED"
[ -f "$HOOK_SRC" ] || err "Chýba $HOOK_SRC"

# ── 1. Platný Cloudflare token na cestu, ktorú vidí host aj kontajner ────────
step "1/5 Cloudflare credentials"

mkdir -p "$CRED_DIR"
if [ -f "$CRED_FILE" ]; then
    cp -a "$CRED_FILE" "$CRED_FILE.bak-$STAMP"
    ok "Záloha starých credentials: $CRED_FILE.bak-$STAMP"
fi
install -m 600 -o root -g root "$SRC_CRED" "$CRED_FILE"
ok "Nainštalovaný platný token do $CRED_FILE (mode 600)"

# ── 2. Oprav cestu ku credentials v renewal configoch ───────────────────────
step "2/5 Renewal configy"

shopt -s nullglob
for conf in "$RENEWAL_DIR"/*.conf; do
    if grep -q '^dns_cloudflare_credentials *= *' "$conf"; then
        current="$(grep -oP '^dns_cloudflare_credentials *= *\K.*' "$conf")"
        if [ "$current" != "$CRED_FILE" ]; then
            cp -a "$conf" "$conf.bak-$STAMP"
            sed -i "s|^dns_cloudflare_credentials *=.*|dns_cloudflare_credentials = $CRED_FILE|" "$conf"
            ok "$(basename "$conf"): $current → $CRED_FILE"
        else
            ok "$(basename "$conf"): cesta už správna"
        fi
    fi
done

# ── 3. Deploy hook ──────────────────────────────────────────────────────────
step "3/5 Deploy hook"

mkdir -p "$HOOK_DIR"

# POZOR: certbot spúšťa KAŽDÝ spustiteľný súbor v tomto adresári bez ohľadu na
# jeho názov. Premenovanie na .disabled teda nestačí – hook treba zbaviť bitu +x.
shopt -s nullglob
for hook in "$HOOK_DIR"/*; do
    [ -f "$hook" ] || continue
    [ -x "$hook" ] || continue
    # Náš symlink necháme, všetko ostatné odstavíme.
    if [ "$(readlink -f "$hook")" = "$(readlink -f "$HOOK_SRC")" ]; then
        continue
    fi
    chmod -x "$hook"
    mv "$hook" "$hook.disabled-$STAMP"
    warn "Cudzí hook odstavený (odobratý +x): $(basename "$hook").disabled-$STAMP"
done

chmod +x "$HOOK_SRC"
ln -sfn "$HOOK_SRC" "$HOOK_DIR/wifi-manager-radius.sh"
ok "Hook nasymlinkovaný: $HOOK_DIR/wifi-manager-radius.sh → $HOOK_SRC"

# ── 4. Obnov certifikát ─────────────────────────────────────────────────────
# Zámerne cez hostiteľský certbot – ten spúšťa certbot.timer, takže tým
# zároveň overíme, že automatická obnova reálne funguje.
step "4/5 Obnova certifikátu"

echo "Stav pred obnovou:"
certbot certificates 2>/dev/null | grep -E "Certificate Name|Expiry Date" || true

echo
echo "Obnovujem $PRIMARY_CERT (--force-renewal, cert je expirovaný)..."
certbot renew --cert-name "$PRIMARY_CERT" --force-renewal --non-interactive

echo
echo "Skúšam obnoviť zvyšné certifikáty..."
certbot renew --non-interactive || warn "Niektoré certifikáty sa neobnovili – pozri výpis vyššie."

# ── 5. Overenie ─────────────────────────────────────────────────────────────
step "5/5 Overenie"

echo "Stav po obnove:"
certbot certificates 2>/dev/null | grep -E "Certificate Name|Expiry Date" || true

echo
echo "Certifikát, ktorý reálne používa FreeRADIUS a nginx:"
openssl x509 -in "$PROJECT_DIR/certs/server.crt" -noout -subject -dates -ext subjectAltName

echo
echo "Suchý beh automatickej obnovy:"
certbot renew --dry-run --non-interactive \
    && ok "Automatická obnova funguje." \
    || err "Dry-run zlyhal – obnova by o 3 mesiace opäť spadla."

echo
ok "Hotovo. Skontroluj ešte, že certbot.timer je aktívny:  systemctl status certbot.timer"
