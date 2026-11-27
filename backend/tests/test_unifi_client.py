"""
Testy UniFi API klienta (apps.sessions.unifi_client) – HTTP volania sú mockované.
"""
import io
import json
import urllib.error
from unittest import mock

import pytest

from apps.sessions import unifi_client


@pytest.fixture(autouse=True)
def unifi_settings(settings):
    settings.UNIFI_API_URL = 'https://192.168.1.1'
    settings.UNIFI_API_KEY = 'test-key'
    settings.UNIFI_SITE = 'default'
    settings.UNIFI_API_VERIFY_SSL = False
    unifi_client.clear_cache()
    yield
    unifi_client.clear_cache()


def _response(payload):
    resp = io.BytesIO(json.dumps(payload).encode())
    resp.__enter__ = lambda s: s
    resp.__exit__ = lambda s, *a: None
    return resp


def _fake_urlopen(routes):
    """routes: {koniec URL: payload}. Zaznamená volané requesty."""
    calls = []

    def fake(request, timeout=None, context=None):
        calls.append(request)
        for suffix, payload in routes.items():
            if request.full_url.endswith(suffix):
                return _response(payload)
        raise AssertionError(f'Neočakávaná URL: {request.full_url}')

    fake.calls = calls
    return fake


def test_hostnames_maps_macs_to_our_format():
    fake = _fake_urlopen({'/api/s/default/rest/user': {'data': [
        {'mac': 'aa:bb:cc:dd:ee:01', 'hostname': 'iPhone'},
        {'mac': 'aa:bb:cc:dd:ee:02', 'hostname': 'Redmi-12', 'name': 'Jano mobil'},
        {'mac': 'aa:bb:cc:dd:ee:03'},
        {'mac': 'ff:ff:ff:ff:ff:ff', 'hostname': 'cudzi'},
    ]}})
    with mock.patch('urllib.request.urlopen', fake):
        result = unifi_client.client_hostnames(
            ['AA-BB-CC-DD-EE-01', 'AA-BB-CC-DD-EE-02', 'AA-BB-CC-DD-EE-03'])

    assert result == {
        'AA-BB-CC-DD-EE-01': 'iPhone',
        'AA-BB-CC-DD-EE-02': 'Jano mobil',  # alias z UniFi má prednosť
    }
    request = fake.calls[0]
    assert request.get_header('X-api-key') == 'test-key'
    assert request.full_url == 'https://192.168.1.1/proxy/network/api/s/default/rest/user'


def test_ap_names_maps_ip_to_name():
    fake = _fake_urlopen({'/api/s/default/stat/device': {'data': [
        {'ip': '192.168.1.212', 'name': 'Kostol'},
        {'ip': '192.168.1.110'},
        {'name': 'bez IP'},
    ]}})
    with mock.patch('urllib.request.urlopen', fake):
        assert unifi_client.ap_names() == {'192.168.1.212': 'Kostol'}


def test_results_are_cached():
    fake = _fake_urlopen({'/stat/device': {'data': [{'ip': '10.0.0.1', 'name': 'AP'}]}})
    with mock.patch('urllib.request.urlopen', fake):
        unifi_client.ap_names()
        unifi_client.ap_names()
    assert len(fake.calls) == 1


@pytest.mark.parametrize('error', [
    urllib.error.URLError('down'),
    urllib.error.HTTPError('u', 401, 'Unauthorized', {}, None),
    TimeoutError(),
    ValueError('bad json'),
])
def test_errors_return_empty_dict(error):
    with mock.patch('urllib.request.urlopen', side_effect=error):
        assert unifi_client.ap_names() == {}
        assert unifi_client.client_hostnames(['AA-BB-CC-DD-EE-01']) == {}


def test_not_configured_skips_http(settings):
    settings.UNIFI_API_KEY = ''
    with mock.patch('urllib.request.urlopen') as urlopen:
        assert unifi_client.ap_names() == {}
        assert unifi_client.client_hostnames(['AA-BB-CC-DD-EE-01']) == {}
    urlopen.assert_not_called()


def test_empty_mac_list_skips_http():
    with mock.patch('urllib.request.urlopen') as urlopen:
        assert unifi_client.client_hostnames([]) == {}
    urlopen.assert_not_called()


def test_invalid_site_is_rejected(settings):
    settings.UNIFI_SITE = '../x'
    with mock.patch('urllib.request.urlopen') as urlopen:
        assert unifi_client.ap_names() == {}
    urlopen.assert_not_called()
