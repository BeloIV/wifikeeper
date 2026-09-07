# TODO – wifi-manager

## Bezpečnosť

- [ ] **RADIUS porty obmedziť na IP UniFi controllera**
  - Momentálne: ak sa pri `setup.sh` nechá UniFi IP prázdna, porty 1812/1813 (UDP) sú otvorené pre všetkých
  - Fix: znova spustiť `bash setup/02-firewall.sh` po zistení IP controllera
  - Premenná: `CFG_UNIFI_IP` v `setup.sh`
  - *Neoverené – nemám prístup k `ufw status` na serveri (chýba sudo), skontroluj ručne*

## Monitoring

- [ ] **Dokončiť alerting na TLS certifikát** – exportér je napísaný a zvalidovaný, ale **nespustený**, a chýbajú alert pravidlá. Kým sa oba kroky nespravia, alerting nefunguje.
  - Hotové: `monitoring/container-stats/cert-stats.sh` + služba `cert-stats` v `docker-compose.monitoring.yml`
  - Zostáva 1: spustiť a overiť metriky
    - `docker compose -f docker-compose.monitoring.yml up -d cert-stats`
    - overiť v Prometheu, že `wifikeeper_cert_expires_in_seconds` sedí (~89 dní k 18. 8. 2026)
  - Zostáva 2: pridať pravidlá do `monitoring/grafana/provisioning/alerting/rules.yml` (skupina `wifikeeper-infra-alerts`, datasource `prometheus`), routing cez existujúcu `email-admin` policy netreba meniť:
    - `wifikeeper_cert_expires_in_seconds < 1814400` (21 dní) → warning
    - `wifikeeper_cert_expires_in_seconds < 604800` (7 dní) → critical
    - `wifikeeper_cert_hostname_ok == 0` → critical (cert nesedí s doménou)
    - `wifikeeper_cert_deploy_lag_seconds > 0` → critical (obnova prešla, ale cert sa nedostal k službám)
    - `wifikeeper_cert_stats_up < 1` → warning (exportér je slepý)
  - **Prečo meriame cert v `certs/` a nie stav `certbot.service`:** cert expiroval 30. 6. 2026 a WiFi prestala ísť zariadeniam, ktoré si overujú server cert; obnova zlyhávala 2× denne sedem týždňov a `certbot.service` končil `status=1/FAILURE` bez toho, aby sa to niekto dozvedel. Sledovať len „podarila sa obnova?“ ale nestačí – pri náprave sa ukázalo, že obnova môže prejsť a cert sa aj tak k službám nedostane (deploy hook spadne, alebo skopíruje nesprávnu lineage). Preto meriame to, čo FreeRADIUS a nginx klientom reálne posielajú.

## RADIUS – limit zariadení a accounting

> Kontext: séria hlásení „pripojí ma, ale neide internet“ (18. 8. 2026). Neboli to
> jedna, ale **tri nezávislé príčiny**: expirovaný TLS cert (vyriešené, viď Monitoring),
> limit zariadení vs. randomizácia MAC, a pokazený accounting. Posledné dve nižšie.

### ⚠️ Všetko nižšie je NASADENÉ ale NECOMMITOVANÉ

Zmeny žijú len v pracovnom strome. `radius/config/` je bind-mount do kontajnera, takže
sa dajú ľahko prepísať a nenávratne stratiť. **Commitni to.**

- `backend/apps/sessions/tasks.py` – fix decode v reaperi
- `radius/config/mods-config/sql/main/postgresql/queries.conf` – `acct_stop_time IS NULL` + ošetrenie Gigawords
- `radius/config/sites-available/default` – `Acct-Interim-Interval := 300`
- `backend/apps/sessions/migrations/0003_device_registration_ttl.py`, `0004_device_ttl_ignore_label.py` – **už aplikované na produkčnú DB**

### Hotové – limit zariadení (18. 8. 2026)

`check_and_register_device()` počítala MAC adresy **navždy**. 80 % adries v registri
(251 z 314) bolo randomizovaných – telefón si zmenil MAC, počítala sa ako nové
zariadenie, limit 2 sa zaplnil a RADIUS vrátil `Access-Reject`. Telefón sa ale s AP
asocioval, takže to na zariadení vyzeralo ako „pripojené, bez internetu“.

Fix: registrácia nevidená 30 dní sa nepočíta a maže sa. Užívateľov na limite **41 → 11**,
registrácií 314 → 129. Záloha pôvodných dát: `backups/user_devices-20260818.sql`.

Pozn.: `user_devices.label` **nie je** adminovo rozhodnutie – píše ho len
`_resolve_device_name()` z UniFi hostname. Migrácia 0003 ho omylom brala ako signál
„nemazať“ a chránila 122 rovnako mŕtvych slotov; 0004 to opravuje.

### Hotové – accounting (20. 8. 2026)

**1. Reaper existoval, ale padal.** `verify_active_sessions` zatvára sessions zariadení,
ktoré sa odpojili bez `Accounting-Stop`. Ale `out.read().decode()` predpokladá UTF-8,
kým `hostapd_cli all_sta` vracia aj názvy zariadení s neplatnými bajtmi. Výnimka sa
odchytila, funkcia vrátila `None` a **celý AP sa preskočil** – na `192.168.1.10` trvalo,
a práve tam viseli 17- a 28-hodinové sessions. Fix: `decode('utf-8', errors='replace')`.
Overené 3 000 vstreknutiami neplatných bajtov do reálneho 32 kB výstupu: súčasný kód
padol 3000/3000, s fixom **0 stratených a 0 vymyslených MAC** (referencia `latin-1`).
Za 7 dní po nasadení: 0 chýb, 2 016 behov, 4 reálne zavreté sessions.

**2. Updaty pretekali medzi sessions.** UniFi **recykluje `Acct-Session-Id`** – namerané
ID `1F0F853CF59A642F` použité pri 6 samostatných pripojeniach za 4 hodiny. `WHERE` v
interim/stop query nefiltrovala na otvorený riadok, takže každý UPDATE prepísal všetkých
6 riadkov hodnotami poslednej session. Fix: `AND acct_stop_time IS NULL`.
Zliate riadky **99,8 % → 0 %** (zvyšných 112 má na oboch riadkoch nulový prenos = náhoda).

> **Pozor na slepú uličku:** pôvodne to vyzeralo ako duplikáty z retransmitu a plán bol
> unique constraint na `acct_unique_id` + `ON CONFLICT DO NOTHING`. **To by bolo zahodilo
> 5 zo 6 reálnych pripojení.** Identické octety neboli dôkaz duplikátu – boli *dôsledkom*
> pretekania. `acct_unique_id` sa legitímne opakuje, constraint tam nepatrí.

**3. Ošetrenie chýbajúcich Gigawords.** `'%{Acct-Input-Gigawords}'::bigint` padne na
`''::bigint`, keď AP atribút nepošle – a zlyhaný Stop = **navždy visiaca session**.
V produkcii 0 výskytov (UniFi ho posiela), ošetrené preventívne cez `COALESCE(NULLIF(...))`.

### Zostáva

- [ ] **`Acct-Interim-Interval := 300` nefunguje spoľahlivo – rozhodnúť, čo s tým**
  - Zabralo len na **180 z 2 165** sessions dlhších ako 15 min (8 %), nerovnomerne na
    všetkých 5 AP – nie je to teda vec modelu AP, ale nekonzistentné chovanie
  - Dominantné: session dostane jeden interim na +1 s a potom **nič až do Stopu**
    (1 512 sessions > 15 min bez periodického interimu)
  - **Dôsledok:** sviežosť `acct_update_time` sa na detekciu visiacich sessions nedá
    použiť vôbec. Reaper podľa „starý update = mŕtva session“ nemá zmysel stavať –
    pri prahu 90 min by zavrel 0, pri 30 min by zabíjal živé
  - Atribút je v configu nechaný (škodiť nemôže), ale ako páka je nepoužiteľný
- [ ] **Pravidlo A pre roamingových duchov** – jediná zostávajúca cesta k visiacim sessions
  - Tá istá MAC otvorená na viacerých AP → ponechaj najnovšiu podľa `acct_start_time`
  - Logika je nepriestrelná: zariadenie nemôže byť asociované na viacerých AP naraz
  - Reaper na to nestačí – **hostapd si po roamingu drží duchov**: to isté zariadenie
    hlásené ako `[AUTH][ASSOC][AUTHORIZED]` na 3 AP naraz s `connected_time` 17,6 h /
    3,5 h / 28 min. Z jeho pohľadu je „pripojené“ všade a nemá čo zavrieť
  - `inactive_msec` ani byte countery tento build AP nevracia, takže inú páku nemáme
  - Bezpečné: uzavretie riadku **nikoho neodpojí** – žiadne CoA, žiadny SSH deauth,
    žiadne signály na `RadiusSession` (v `apps.py` je len `post_migrate`)
- [ ] **Zistiť, kde sú AP reálne spravované** – bez toho sa hodinový interim nedá zmeniť
  - UniFi kontajner v tomto stacku to **nie je**: profil „Free Radius“ má
    `interim_update_interval: 3600`, ale aj `accounting_enabled: false`,
    `interim_update_enabled: false`, prázdne `acct_servers` a `auth_servers: 192.168.1.120`
    (náš FreeRADIUS je na `.222`) – pričom accounting reálne chodí
  - Všetky AP tam majú `state=undefined` a žiadny `last_seen`
  - **Dopad aj mimo tohto:** názvy zariadení v Live a Histórii (`_unifi_hostnames`,
    `_resolve_device_name`) čítajú z tohto istého kontroléra – pravdepodobne preto malo
    názov len 54 % registrácií. A `unifi.user.last_seen` sa **nedá** brať ako pravda
    o tom, kto je pripojený (vyzerá byť písané pri odpojení)
- [ ] **`amaliastvartakova@zsgmikpresov.sk` – zvýšiť limit v admin paneli**
  - Jediný prípad rýchlej rotácie MAC: 5 rôznych adries za jeden deň, TTL jej nepomôže
  - Trvalé riešenie je vypnúť na jej telefóne privátnu/rotujúcu MAC pre túto sieť
- [ ] **Duplicitné/zliate historické dáta sa už rozpliesť nedajú** – octety per-session
  pred 20. 8. 2026 sú nezvratne zliate, Live aj História za to obdobie nadhodnocujú

### Sandbox na ďalšie testy

DB `sandbox` v `wifikeeper-postgres-1` (74 130 riadkov `radius_sessions` po dedupe).
Sandbox FreeRADIUS sa dá postaviť z kópie `radius/config` s `FR_POSTGRES_DB=sandbox` na
sieti `wifikeeper_default`, bez publikovaných portov – accounting sa testuje `radclient`om
zvnútra kontajnera. Pozor: `vlan_policy` odmieta užívateľa bez `Tunnel-Private-Group-Id`
(nie je statická, ako tvrdí CLAUDE.md), takže testovací užívateľ potrebuje VLAN atribúty.

## Emaily

- [ ] **Profilová fotka odosielateľa (Gravatar)** – aby sa pri emailoch z `no-reply@salezianipresov.xyz` zobrazovalo WiFi Manager logo namiesto prázdneho avatara v Gmail/Outlook/Apple Mail
  - Zaregistrovať účet na gravatar.com pre `no-reply@salezianipresov.xyz`
  - Nahrať logo (`backend/assets/email-logo.png` alebo `frontend/src/assets/logo-source.jpg`)
  - Zadarmo, funguje v Outlooku/Apple Mail; v Gmaile nie je garantované (na spoľahlivé zobrazenie v Gmaile s modrou fajočkou by bol potrebný platený BIMI certifikát)

## Testovanie

- [ ] **Backend testy** – existujú (`backend/tests/`), ale **24 z 40 padá** (`docker compose exec backend pip install -r requirements-dev.txt && python -m pytest`)
- [ ] **Frontend testy** – existujú (`frontend/src/test/`), 2 z 19 padajú (`api.test.ts` očakáva starý `Authorization` header namiesto aktuálnej cookie-based JWT autentifikácie – test treba prepísať)

## DNS – Cloudflare (salezianipresov.xyz)

### Mail server – plán zo Stalwart bol opustený
- Stalwart nie je nikde nasadený (žiadny kontajner, žiadne súbory na serveri)
- Namiesto toho beží **Cloudflare Email Routing** (`MX` → `route1-3.mx.cloudflare.net`), reálne funkčné
- `A mail.salezianipresov.xyz` (šedý mrak, správne) aj `TXT stalwart._domainkey` v DNS ešte existujú ako pozostatok pôvodného plánu – zváž, či ich zmazať, alebo Stalwart naozaj nasadiť
- **SPF nezahŕňa Brevo**: aktuálne `v=spf1 include:_spf.mx.cloudflare.net ~all`, pôvodný plán chcel aj `include:spf.brevo.com` – keďže appka reálne posiela cez Brevo SMTP, toto je medzera v anti-spam ochrane (DKIM pre Brevo je nastavené OK cez `brevo1/2._domainkey`, len SPF chýba)
  - Fix: `v=spf1 include:_spf.mx.cloudflare.net include:spf.brevo.com ~all`

---

**Hotovo (overené priamo v kóde/Cloudflare API, odstránené z listu):**
JWT token refresh v `api.ts`, duplikované Next.js stránky, `.env` vyplnený a stack beží, SMTP/Celery emaily reálne fungujú (otestované), DNS A/MX/DKIM/DMARC pre web+Brevo, Cloudflare API token pre Certbot, `radius.salezianipresov.xyz` A záznam.
