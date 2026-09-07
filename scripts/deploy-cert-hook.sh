#!/bin/bash
# =============================================================================
# Let's Encrypt deploy hook – spustí sa po každom úspešnom obnovení certifikátu
# Nakopíruje cert do ./certs/ (pre FreeRADIUS + nginx) a reštartuje služby.
#
# Inštalácia:
#   chmod +x scripts/deploy-cert-hook.sh
#   sudo ln -sfn /absolútna/cesta/k/scripts/deploy-cert-hook.sh \
#                /etc/letsencrypt/renewal-hooks/deploy/wifi-manager-radius.sh
#
# Premenné prostredia nastavuje certbot automaticky:
#   RENEWED_LINEAGE  – cesta k obnovenému certifikátu (/etc/letsencrypt/live/DOMAIN)
#   RENEWED_DOMAINS  – zoznam domén oddelený medzerami
#
# Voliteľné:
#   WIFIMANAGER_DIR              – koreň projektu (default: odvodí sa z cesty skriptu)
#   WIFIMANAGER_UPDATE_LDAP_CERTS=1 – aktualizovať aj OpenLDAP certy (default: nie,
#                                  viď sekciu OpenLDAP nižšie)
# =============================================================================

set -e

# ── Zisti koreň projektu ─────────────────────────────────────────────────────
# readlink -f rozbalí symlink z /etc/letsencrypt/renewal-hooks/deploy/ späť
# na skutočný súbor v repozitári, takže cesta sedí aj po presune projektu.
SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
DEFAULT_DIR="$(dirname "$(dirname "$SCRIPT_PATH")")"
WIFIMANAGER_DIR="${WIFIMANAGER_DIR:-$DEFAULT_DIR}"
CERTS_DIR="$WIFIMANAGER_DIR/certs"

echo "[$(date)] Deploy hook spustený pre: $RENEWED_DOMAINS"
echo "  Certifikát: $RENEWED_LINEAGE"
echo "  Projekt:    $WIFIMANAGER_DIR"

[ -d "$CERTS_DIR" ] || { echo "CHYBA: $CERTS_DIR neexistuje"; exit 1; }

# ── Reaguj len na certifikát, ktorý služby reálne používajú ──────────────────
# Certbot spúšťa deploy hook pre KAŽDÚ obnovenú lineage. Ak je na serveri viac
# certifikátov (napr. aj radius.<doména>), bez tejto kontroly by do certs/
# zapísala tá, ktorá sa obnovila ako posledná – a FreeRADIUS by zrazu klientom
# posielal cert s iným CN, čo znamená nové bezpečnostné dialógy na zariadeniach.
PRIMARY_DOMAIN="${WIFIMANAGER_CERT_DOMAIN:-}"
if [ -z "$PRIMARY_DOMAIN" ] && [ -f "$WIFIMANAGER_DIR/.env" ]; then
    PRIMARY_DOMAIN="$(grep -oP '^\s*DOMAIN\s*=\s*\K.*' "$WIFIMANAGER_DIR/.env" \
                      | tr -d '"'\''[:space:]' | head -1)"
fi

if [ -z "$PRIMARY_DOMAIN" ]; then
    echo "  CHYBA: nepodarilo sa zistiť doménu (DOMAIN v .env ani WIFIMANAGER_CERT_DOMAIN)."
    exit 1
fi

if [ "$(basename "$RENEWED_LINEAGE")" != "$PRIMARY_DOMAIN" ]; then
    echo "  Preskakujem – táto lineage nie je primárna ($PRIMARY_DOMAIN). Nič sa nemení."
    exit 0
fi

echo "  Primárna doména: $PRIMARY_DOMAIN ✓"

# ── Nájdi kontajnery podľa compose labelu ────────────────────────────────────
# Nepoužívame pevné názvy – tie závisia od názvu compose projektu (adresára)
# a pri presune/premenovaní by hook ticho zlyhal.
find_container() {
    docker ps --filter "label=com.docker.compose.service=$1" \
              --filter "status=running" --format '{{.Names}}' | head -1
}

RADIUS_CONTAINER="$(find_container freeradius)"
NGINX_CONTAINER="$(find_container nginx)"

# ── Skopíruj LE certy do ./certs/ (s -L = dereference symlinkov) ─────────────
# LE ukladá v live/ symlinky na archive/ – v Docker kontajneri by boli rozbité.
# Kopírujeme fyzické súbory s názvami, ktoré FreeRADIUS očakáva.
cp -L "$RENEWED_LINEAGE/fullchain.pem" "$CERTS_DIR/server.crt"
cp -L "$RENEWED_LINEAGE/privkey.pem"   "$CERTS_DIR/server.key"

# Verejný cert – nech ho vie čítať ktokoľvek vrátane démonov v kontajneroch.
OWNER="$(stat -c '%u:%g' "$WIFIMANAGER_DIR")"
chmod 644 "$CERTS_DIR/server.crt"
chown "$OWNER" "$CERTS_DIR/server.crt"

# Privátny kľúč – POZOR na oprávnenia.
# FreeRADIUS démon v kontajneri nebeží ako root, ale ako `freerad` (uid/gid 101),
# kým súbory na hoste vlastní projektový používateľ (uid 1000). Doterajší stav
# fungoval len vďaka world-read bitu (644). Slepý `chmod 640` by démonovi zobral
# prístup ku kľúču a FreeRADIUS by po obnove vôbec nenaštartoval.
# Preto kľúč priradíme skupine, pod ktorou démon reálne beží, a až potom 640.
# (nginx číta kľúč ako root master proces, tomu oprávnenia neprekážajú.)
RADIUS_GID=""
if [ -n "$RADIUS_CONTAINER" ]; then
    RADIUS_GID="$(docker exec "$RADIUS_CONTAINER" id -g freerad 2>/dev/null || true)"
fi

if [ -n "$RADIUS_GID" ]; then
    chown "root:$RADIUS_GID" "$CERTS_DIR/server.key"
    chmod 640 "$CERTS_DIR/server.key"
    echo "  server.key → root:$RADIUS_GID, mode 640"
else
    # Kontajner nebeží / gid sa nedá zistiť. Radšej funkčný server ako zamknutý
    # kľúč – necháme 644 (doterajšie správanie) a nahlásime to.
    chmod 644 "$CERTS_DIR/server.key"
    chown "$OWNER" "$CERTS_DIR/server.key"
    echo "  VAROVANIE: gid freerad sa nepodarilo zistiť – server.key ponechaný na 644."
fi

echo "[$(date)] Certifikáty skopírované do $CERTS_DIR"
echo "  server.crt ← fullchain.pem"
echo "  server.key ← privkey.pem"

# dh a ca.crt sú statické (generované raz cez scripts/gen-self-signed.sh) – nemeniť

# ── OpenLDAP certy (voliteľné, default vypnuté) ──────────────────────────────
# OpenLDAP kontajner si generuje vlastný self-signed cert a jeho ca.crt je
# symlink do filesystému kontajnera. Prepísanie certifikátmi z Let's Encrypt
# mení TLS konfiguráciu LDAPu – to je samostatné rozhodnutie, nie vedľajší efekt
# obnovy WiFi certifikátu. Zapni vedome cez WIFIMANAGER_UPDATE_LDAP_CERTS=1.
LDAP_CERTS_DIR="$WIFIMANAGER_DIR/data/ldap-certs"
if [ "${WIFIMANAGER_UPDATE_LDAP_CERTS:-0}" = "1" ] && [ -d "$LDAP_CERTS_DIR" ]; then
    cp -L "$RENEWED_LINEAGE/fullchain.pem" "$LDAP_CERTS_DIR/ldap.crt"
    cp -L "$RENEWED_LINEAGE/privkey.pem"   "$LDAP_CERTS_DIR/ldap.key"
    cp -L "$RENEWED_LINEAGE/chain.pem"     "$LDAP_CERTS_DIR/ca.crt"
    chmod 640 "$LDAP_CERTS_DIR/ldap.key"
    echo "[$(date)] OpenLDAP certifikáty aktualizované."
fi

# ── Reštartuj FreeRADIUS ─────────────────────────────────────────────────────
# POZOR: SIGHUP tu nestačí. FreeRADIUS 3 pri HUP znovu načíta len časť modulov
# a TLS certifikát v rlm_eap medzi ne nepatrí – server by ďalej posielal starý
# cert. Preto plný reštart (výpadok pár sekúnd, RADIUS klienti si request zopakujú).
if [ -n "$RADIUS_CONTAINER" ]; then
    docker restart "$RADIUS_CONTAINER"
    echo "[$(date)] FreeRADIUS reštartovaný ($RADIUS_CONTAINER)."

    # Overenie, že naozaj nabehol – tichý pád po obnove certifikátu je presne
    # ten scenár, ktorý spôsobil pôvodný výpadok.
    sleep 5
    if [ -z "$(find_container freeradius)" ]; then
        echo "[$(date)] CHYBA: FreeRADIUS po reštarte nebeží! Skontroluj:"
        echo "           docker logs $RADIUS_CONTAINER"
        exit 1
    fi
    echo "[$(date)] FreeRADIUS beží."
else
    echo "[$(date)] VAROVANIE: FreeRADIUS kontajner nebeží – reštartuj ho manuálne."
    exit 1
fi

# ── Reload nginx ─────────────────────────────────────────────────────────────
if [ -n "$NGINX_CONTAINER" ]; then
    docker exec "$NGINX_CONTAINER" nginx -s reload
    echo "[$(date)] Nginx reloadovaný ($NGINX_CONTAINER)."
else
    echo "[$(date)] VAROVANIE: nginx kontajner nebeží – preskakujem reload."
fi

echo "[$(date)] Deploy hook dokončený."
