#!/bin/sh
# Exportuje stav TLS certifikátu do Prometheus textfile formátu.
#
# Prečo meriame certifikát v ./certs/ a nie stav certbot.service:
#   Certifikát 30. 6. 2026 expiroval a WiFi prestala fungovať zariadeniam,
#   ktoré si overujú server cert. Obnova zlyhávala 2x denne sedem tyzdnov
#   a nikto sa to nedozvedel. Sledovat len "podarila sa obnova?" ale nestaci —
#   pri naprave sa ukazalo, ze obnova moze prejst a certifikat sa aj tak
#   k sluzbam nedostane:
#     - deploy hook spadne (zle nazvy kontajnerov / zle opravnenia kluca)
#     - hook skopiruje NESPRAVNU lineage (na serveri je viac certifikatov)
#   Preto meriame to, co FreeRADIUS a nginx klientom realne posielaju:
#   subor certs/server.crt. To pokryva vsetky tri zlyhania naraz.
#
# Navyse porovnavame s tym, co ma Let's Encrypt v /etc/letsencrypt — ak je tam
# novsi certifikat nez v certs/, obnova presla ale deploy hook zlyhal.
set -u

OUT_DIR="/textfile"
TMP="$OUT_DIR/cert_stats.prom.tmp"
FINAL="$OUT_DIR/cert_stats.prom"

SERVED_CERT="/certs/server.crt"
LE_DIR="/etc/letsencrypt/live"
DOMAIN="${DOMAIN:-}"
INTERVAL="${CERT_STATS_INTERVAL:-300}"

# openssl nie je v base image; doinstalujeme s opakovanim, aby restart
# kontajnera bez siete neznamenal trvalo slepy monitoring.
while ! command -v openssl >/dev/null 2>&1; do
    apk add --no-cache openssl >/dev/null 2>&1 || {
        echo "cert-stats: apk add openssl zlyhal, skusim o 30s" >&2
        sleep 30
    }
done

# notAfter certifikatu ako unix timestamp; prazdne ak sa neda precitat
cert_not_after_ts() {
    _end=$(openssl x509 -in "$1" -noout -enddate -dateopt iso_8601 2>/dev/null | cut -d= -f2)
    [ -n "$_end" ] || return 1
    date -D "%Y-%m-%d %H:%M:%SZ" -d "$_end" +%s 2>/dev/null
}

while true; do
    now=$(date +%s)
    up=1

    {
        echo "# HELP wifikeeper_cert_not_after_timestamp_seconds Koniec platnosti certifikatu (unix cas)"
        echo "# TYPE wifikeeper_cert_not_after_timestamp_seconds gauge"
        echo "# HELP wifikeeper_cert_expires_in_seconds Kolko sekund zostava do expiracie (zaporne = expirovany)"
        echo "# TYPE wifikeeper_cert_expires_in_seconds gauge"
        echo "# HELP wifikeeper_cert_hostname_ok 1 ak certifikat plati pre ocakavanu domenu, inak 0"
        echo "# TYPE wifikeeper_cert_hostname_ok gauge"
        echo "# HELP wifikeeper_cert_deploy_lag_seconds O kolko je certifikat v Let's Encrypt novsi nez nasadeny (>0 = deploy hook zlyhal)"
        echo "# TYPE wifikeeper_cert_deploy_lag_seconds gauge"

        # ── Certifikat, ktory sluzby realne posielaju ────────────────────────
        served_ts=""
        if [ -r "$SERVED_CERT" ]; then
            served_ts=$(cert_not_after_ts "$SERVED_CERT" || true)
        fi

        if [ -n "$served_ts" ]; then
            echo "wifikeeper_cert_not_after_timestamp_seconds{source=\"served\"} $served_ts"
            echo "wifikeeper_cert_expires_in_seconds{source=\"served\"} $((served_ts - now))"

            # Plati cert naozaj pre nasu domenu? Zachyti pripad, ked deploy hook
            # skopiruje cert inej lineage (napr. radius.<domena>).
            if [ -n "$DOMAIN" ]; then
                if openssl x509 -in "$SERVED_CERT" -noout -checkhost "$DOMAIN" >/dev/null 2>&1; then
                    echo "wifikeeper_cert_hostname_ok{source=\"served\"} 1"
                else
                    echo "wifikeeper_cert_hostname_ok{source=\"served\"} 0"
                fi
            fi
        else
            echo "cert-stats: nedá sa prečítať $SERVED_CERT" >&2
            up=0
        fi

        # ── Co ma Let's Encrypt (ak je adresar dostupny) ─────────────────────
        if [ -n "$DOMAIN" ] && [ -r "$LE_DIR/$DOMAIN/cert.pem" ]; then
            le_ts=$(cert_not_after_ts "$LE_DIR/$DOMAIN/cert.pem" || true)
            if [ -n "$le_ts" ]; then
                echo "wifikeeper_cert_not_after_timestamp_seconds{source=\"letsencrypt\"} $le_ts"
                if [ -n "$served_ts" ]; then
                    # >0 znamena: LE ma novsi cert, ale k sluzbam sa nedostal
                    echo "wifikeeper_cert_deploy_lag_seconds $((le_ts - served_ts))"
                fi
            fi
        fi

        echo "# HELP wifikeeper_cert_stats_up 1 ak exporter dokazal precitat certifikat"
        echo "# TYPE wifikeeper_cert_stats_up gauge"
        echo "wifikeeper_cert_stats_up $up"
    } > "$TMP"

    mv "$TMP" "$FINAL"
    sleep "$INTERVAL"
done
