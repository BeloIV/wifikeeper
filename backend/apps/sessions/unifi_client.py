"""
Klient pre UniFi Network API na UniFi konzole (UCG Ultra) – zdroj názvov zariadení
a AP pre zoznamy sessions.

Autentifikácia API kľúčom (hlavička X-API-KEY), kľúč sa vytvára v UniFi Network
→ Integrations. Používajú sa klasické endpointy (`/proxy/network/api/s/<site>/…`),
ktoré vracajú rovnaké dáta ako kedysi MongoDB self-hosted controllera.

Názvy sú len doplnková informácia: pri akomkoľvek probléme (UCG nedostupná, zlý
kľúč, timeout) funkcie vrátia prázdny dict a zoznamy sa zobrazia s holou MAC/IP.
Výsledky sa krátko cachujú v procese, aby každé načítanie stránky nerobilo
dotaz na UCG (rest/user vracia všetkých známych klientov naraz).
"""
import json
import logging
import re
import ssl
import threading
import time
import urllib.request

from django.conf import settings

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 60
REQUEST_TIMEOUT_SECONDS = 3
_SITE_RE = re.compile(r'[A-Za-z0-9_-]{1,64}')

_cache: dict[str, tuple[float, dict[str, str]]] = {}
_cache_lock = threading.Lock()


def clear_cache() -> None:
    with _cache_lock:
        _cache.clear()


def client_hostnames(mac_addresses: list[str]) -> dict[str, str]:
    """
    Názvy klientskych zariadení pre zadané MAC adresy v našom formáte
    (AA-BB-CC-DD-EE-FF). Alias nastavený v UniFi má prednosť pred hostname.
    """
    if not mac_addresses:
        return {}
    by_unifi_mac = _cached('clients', _fetch_client_names)
    result = {}
    for mac in mac_addresses:
        name = by_unifi_mac.get(mac.replace('-', ':').lower())
        if name:
            result[mac] = name
    return result


def ap_names() -> dict[str, str]:
    """Názvy UniFi zariadení (AP, switche) podľa IP: {'192.168.1.212': 'Kostol'}."""
    return _cached('devices', _fetch_device_names)


def _fetch_client_names() -> dict[str, str]:
    return {
        c['mac'].lower(): c.get('name') or c['hostname']
        for c in _get('rest/user')
        if c.get('mac') and (c.get('name') or c.get('hostname'))
    }


def _fetch_device_names() -> dict[str, str]:
    return {
        d['ip']: d['name']
        for d in _get('stat/device')
        if d.get('ip') and d.get('name')
    }


def _cached(key: str, fetch) -> dict[str, str]:
    if not _is_configured():
        return {}
    now = time.monotonic()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < CACHE_TTL_SECONDS:
            return hit[1]
    try:
        value = fetch()
    except Exception:
        logger.warning('Nepodarilo sa načítať dáta z UniFi API (%s)', key, exc_info=True)
        return {}
    with _cache_lock:
        _cache[key] = (now, value)
    return value


def _is_configured() -> bool:
    if not (settings.UNIFI_API_URL and settings.UNIFI_API_KEY):
        return False
    if not _SITE_RE.fullmatch(settings.UNIFI_SITE):
        logger.error('Neplatný UNIFI_SITE: %r', settings.UNIFI_SITE)
        return False
    return True


def _get(path: str) -> list[dict]:
    url = f"{settings.UNIFI_API_URL.rstrip('/')}/proxy/network/api/s/{settings.UNIFI_SITE}/{path}"
    request = urllib.request.Request(url, headers={
        'X-API-KEY': settings.UNIFI_API_KEY,
        'Accept': 'application/json',
    })
    with urllib.request.urlopen(
        request, timeout=REQUEST_TIMEOUT_SECONDS, context=_ssl_context()
    ) as response:
        payload = json.load(response)
    data = payload.get('data') if isinstance(payload, dict) else None
    if not isinstance(data, list):
        raise ValueError(f'Neočakávaná odpoveď UniFi API z {path}')
    return data


def _ssl_context() -> ssl.SSLContext:
    if settings.UNIFI_API_VERIFY_SSL:
        return ssl.create_default_context()
    # UCG má self-signed certifikát; komunikácia ide len po lokálnej sieti.
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    return context
