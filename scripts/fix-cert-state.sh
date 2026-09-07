#!/bin/bash
# =============================================================================
# Náprava stavu po prvom behu fix-cert-renewal.sh.
#
# Čo sa pokazilo:
#   1. Certbot spúšťa KAŽDÝ spustiteľný súbor v renewal-hooks/deploy/ bez ohľadu
#      na názov. Premenovanie starého hooku na *.disabled-* ho teda nevyplo –
#      ďalej bežal, hlásil "no such service: radius" a vyrobil certs/server.pem.
#   2. Deploy hook nekontroloval, KTORÁ lineage sa obnovila. Po obnove
#      radius.salezianipresov.xyz prepísal certs/server.crt jej certifikátom,
#      takže FreeRADIUS začal klientom posielať cert s iným CN.
#
# Tento skript stav vráti do poriadku bez ďalšej obnovy (žiadne volanie na
# Let's Encrypt, žiadny dopad na rate limity).
#
# Použitie:
#   sudo bash scripts/fix-cert-state.sh
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
CERTS_DIR="$PROJECT_DIR/certs"
HOOK_DIR="/etc/letsencrypt/renewal-hooks/deploy"
HOOK_SRC="$SCRIPT_DIR/deploy-cert-hook.sh"
STAMP="$(date +%Y%m%d-%H%M%S)"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
ok()   { echo -e "${GREEN}✓${NC} $*"; }
warn() { echo -e "${YELLOW}!${NC} $*"; }
err()  { echo -e "${RED}✗${NC} $*"; exit 1; }
step() { echo -e "\n${YELLOW}──── $* ────${NC}"; }

[ "$EUID" -eq 0 ] || err "Spusti ako root: sudo bash scripts/fix-cert-state.sh"
[ -x "$HOOK_SRC" ] || err "Chýba spustiteľný $HOOK_SRC"

DOMAIN="$(grep -oP '^\s*DOMAIN\s*=\s*\K.*' "$PROJECT_DIR/.env" | tr -d '"'\''[:space:]' | head -1)"
[ -n "$DOMAIN" ] || err "DOMAIN sa nedá načítať z .env"
LINEAGE="/etc/letsencrypt/live/$DOMAIN"
[ -d "$LINEAGE" ] || err "Neexistuje $LINEAGE"

echo "Primárna doména: $DOMAIN"

# ── 1. Odstav všetky cudzie hooky ────────────────────────────────────────────
step "1/4 Deploy hooky"

shopt -s nullglob
found_stale=0
for hook in "$HOOK_DIR"/*; do
    [ -f "$hook" ] || continue
    [ -x "$hook" ] || continue
    if [ "$(readlink -f "$hook")" = "$(readlink -f "$HOOK_SRC")" ]; then
        ok "Ponechaný náš hook: $(basename "$hook")"
        continue
    fi
    chmod -x "$hook"
    mv "$hook" "$hook.disabled-$STAMP"
    warn "Odstavený (odobratý +x): $(basename "$hook").disabled-$STAMP"
    found_stale=1
done
[ "$found_stale" -eq 0 ] && ok "Žiadne cudzie spustiteľné hooky."

echo
echo "Obsah $HOOK_DIR:"
ls -la "$HOOK_DIR"

# ── 2. Odstráň nepatriaci server.pem ─────────────────────────────────────────
step "2/4 Upratanie certs/"

if [ -f "$CERTS_DIR/server.pem" ]; then
    mv "$CERTS_DIR/server.pem" "$CERTS_DIR/server.pem.orphan-$STAMP"
    warn "server.pem (vyrobil starý hook, nič ho nečíta) odložený ako server.pem.orphan-$STAMP"
else
    ok "server.pem neexistuje."
fi

# ── 3. Nahraj správnu lineage cez opravený hook ──────────────────────────────
step "3/4 Obnova správneho certifikátu v certs/"

echo "Pred:"
openssl x509 -in "$CERTS_DIR/server.crt" -noout -subject -dates 2>/dev/null || true

# Hook je teraz lineage-aware, takže ho zavoláme presne pre primárnu doménu.
# Skopíruje certy, nastaví oprávnenia, reštartuje FreeRADIUS a reloadne nginx.
RENEWED_LINEAGE="$LINEAGE" \
RENEWED_DOMAINS="$DOMAIN" \
    bash "$HOOK_SRC"

# ── 4. Overenie ──────────────────────────────────────────────────────────────
step "4/4 Overenie"

echo "Po:"
openssl x509 -in "$CERTS_DIR/server.crt" -noout -subject -dates -ext subjectAltName

echo
ls -la "$CERTS_DIR"

echo
ok "Hotovo."
