from django.db import migrations


# Registrácie zariadení doteraz platili navždy. 80 % MAC adries v registri je
# randomizovaných (telefóny) — pri každom „zabudnutí siete“ alebo rotácii MAC
# vznikla nová registrácia, ktorá natrvalo zabrala slot v limite. Reálny dopad:
# 41 zo 157 používateľov malo limit plný, z toho 35 mŕtvymi slotmi, a ich telefón
# dostal Access-Reject — na zariadení to vyzerá ako „pripojené, ale bez internetu“.
#
# Registrácia nevidená TTL dní sa preto nepočíta a rovno sa maže. Ak sa zariadenie
# vráti, zaregistruje sa znova ako nové — proti limitu to je správne, lebo je opäť
# aktívne. Registrácie, ktorým admin nastavil label, sa nemažú nikdy: ten label je
# signál, že o zariadení niekto vedome rozhodol.
DEVICE_TTL_DAYS = 30

FUNCTION_SQL = f"""
    CREATE OR REPLACE FUNCTION check_and_register_device(p_username TEXT, p_mac TEXT)
    RETURNS TEXT AS $$
    DECLARE
        v_max_devices   INTEGER;
        v_device_count  INTEGER;
        v_registered    JSONB;
    BEGIN
        IF p_username IS NULL OR p_username = ''
           OR p_mac IS NULL OR p_mac = '' THEN
            RETURN 'OK';
        END IF;

        -- Uvolni slot po zariadeniach, ktoré sa už {DEVICE_TTL_DAYS} dní neprihlásili.
        DELETE FROM user_devices
        WHERE username = p_username
          AND label = ''
          AND last_seen < NOW() - INTERVAL '{DEVICE_TTL_DAYS} days';

        IF EXISTS (
            SELECT 1 FROM user_devices
            WHERE username = p_username AND mac_address = p_mac
        ) THEN
            UPDATE user_devices
            SET last_seen = NOW()
            WHERE username = p_username AND mac_address = p_mac;
            RETURN 'OK';
        END IF;

        SELECT COALESCE(max_devices, 2) INTO v_max_devices
        FROM user_device_limits WHERE username = p_username;
        v_max_devices := COALESCE(v_max_devices, 2);

        SELECT COUNT(*) INTO v_device_count
        FROM user_devices WHERE username = p_username;

        IF v_device_count >= v_max_devices THEN
            SELECT COALESCE(jsonb_agg(mac_address), '[]'::jsonb)
            INTO v_registered
            FROM user_devices WHERE username = p_username;

            INSERT INTO device_limit_events
                (username, blocked_mac, registered_macs, notification_sent)
            SELECT p_username, p_mac, v_registered, FALSE
            WHERE NOT EXISTS (
                SELECT 1 FROM device_limit_events
                WHERE username = p_username
                  AND blocked_mac = p_mac
                  AND event_time > NOW() - INTERVAL '5 minutes'
            );

            PERFORM pg_notify('device_limit_exceeded', p_username);

            RETURN 'EXCEEDED';
        END IF;

        INSERT INTO user_devices (username, mac_address, first_seen, last_seen)
        VALUES (p_username, p_mac, NOW(), NOW())
        ON CONFLICT (username, mac_address) DO UPDATE SET last_seen = NOW();

        RETURN 'OK';
    END;
    $$ LANGUAGE plpgsql;
"""

# Pôvodná verzia funkcie z 0001_initial — bez TTL, počíta registrácie navždy.
FUNCTION_SQL_BEFORE = """
    CREATE OR REPLACE FUNCTION check_and_register_device(p_username TEXT, p_mac TEXT)
    RETURNS TEXT AS $$
    DECLARE
        v_max_devices   INTEGER;
        v_device_count  INTEGER;
        v_registered    JSONB;
    BEGIN
        IF p_username IS NULL OR p_username = ''
           OR p_mac IS NULL OR p_mac = '' THEN
            RETURN 'OK';
        END IF;

        IF EXISTS (
            SELECT 1 FROM user_devices
            WHERE username = p_username AND mac_address = p_mac
        ) THEN
            UPDATE user_devices
            SET last_seen = NOW()
            WHERE username = p_username AND mac_address = p_mac;
            RETURN 'OK';
        END IF;

        SELECT COALESCE(max_devices, 2) INTO v_max_devices
        FROM user_device_limits WHERE username = p_username;
        v_max_devices := COALESCE(v_max_devices, 2);

        SELECT COUNT(*) INTO v_device_count
        FROM user_devices WHERE username = p_username;

        IF v_device_count >= v_max_devices THEN
            SELECT COALESCE(jsonb_agg(mac_address), '[]'::jsonb)
            INTO v_registered
            FROM user_devices WHERE username = p_username;

            INSERT INTO device_limit_events
                (username, blocked_mac, registered_macs, notification_sent)
            SELECT p_username, p_mac, v_registered, FALSE
            WHERE NOT EXISTS (
                SELECT 1 FROM device_limit_events
                WHERE username = p_username
                  AND blocked_mac = p_mac
                  AND event_time > NOW() - INTERVAL '5 minutes'
            );

            PERFORM pg_notify('device_limit_exceeded', p_username);

            RETURN 'EXCEEDED';
        END IF;

        INSERT INTO user_devices (username, mac_address, first_seen, last_seen)
        VALUES (p_username, p_mac, NOW(), NOW())
        ON CONFLICT (username, mac_address) DO UPDATE SET last_seen = NOW();

        RETURN 'OK';
    END;
    $$ LANGUAGE plpgsql;
"""

# Jednorazové dočistenie existujúceho registra. Funkcia mŕtve sloty maže až keď sa
# používateľ nabudúce prihlási novým zariadením — kto je na limite, sa už ale
# neprihlási, takže by sa z toho sám nevyhrabal.
PURGE_SQL = f"""
    DELETE FROM user_devices
    WHERE label = ''
      AND last_seen < NOW() - INTERVAL '{DEVICE_TTL_DAYS} days';
"""


class Migration(migrations.Migration):

    dependencies = [
        ('radius_sessions', '0002_device_limit_events_event_time_default'),
    ]

    operations = [
        migrations.RunSQL(sql=FUNCTION_SQL, reverse_sql=FUNCTION_SQL_BEFORE),
        # Mazanie sa nedá vrátiť, ale ani nemusí: zariadenia sa pri ďalšom
        # prihlásení zaregistrujú samé.
        migrations.RunSQL(sql=PURGE_SQL, reverse_sql=migrations.RunSQL.noop),
    ]
