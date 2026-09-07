from django.db import migrations


# 0003 nemazalo registrácie, ktoré majú vyplnený label — s tým, že label je signál
# adminovho rozhodnutia. Nie je: jediné miesto, ktoré label zapisuje, je
# _resolve_device_name() v apps/sessions/views.py, ktorý ťahá hostname z UniFi pri
# prezeraní zoznamu. Preto v registri viseli labely ako „iPhone“ či „Redmi-13“ a
# chránili 122 rovnako mŕtvych slotov ako tie bez labelu.
#
# Label sa navyše pri návrate zariadenia z UniFi doplní znova, takže mazaním sa nič
# nestráca.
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

PURGE_SQL = f"""
    DELETE FROM user_devices
    WHERE last_seen < NOW() - INTERVAL '{DEVICE_TTL_DAYS} days';
"""


class Migration(migrations.Migration):

    dependencies = [
        ('radius_sessions', '0003_device_registration_ttl'),
    ]

    operations = [
        # Reverz nechávame na 0003 — to si drží pôvodnú verziu funkcie bez TTL.
        migrations.RunSQL(sql=FUNCTION_SQL, reverse_sql=migrations.RunSQL.noop),
        migrations.RunSQL(sql=PURGE_SQL, reverse_sql=migrations.RunSQL.noop),
    ]
