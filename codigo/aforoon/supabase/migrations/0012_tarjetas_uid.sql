-- AforoON · tarjetas por UID (puente hacia la fase 5).
-- Para probar el lector ESP32 de punta a punta: una tarjeta cualquiera (MIFARE, NTAG) se
-- asocia a una persona por su UID y, al acercarla, recepción registra el acceso como "nfc".
-- El UID no es secreto (se puede copiar), así que esto es solo para pruebas y el piloto
-- controlado; la fase 5 usa NTAG 424 DNA con SUN. Como el RUT, el UID no se guarda: solo su
-- huella HMAC (credenciales.huella_uid, de la 0010).

/** "E3:A9:EE:E3" o "e3a9eee3" → "E3A9EEE3". Nulo si no son 4, 7 o 10 bytes en hexadecimal. */
create or replace function uid_normalizado(p_uid text) returns text
language sql immutable as $$
  select case when u ~ '^([0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$' then u end
  from (select upper(regexp_replace(coalesce(p_uid, ''), '[^0-9A-Fa-f]', '', 'g')) as u) x
$$;

/** Huella del UID (con un prefijo para que no coincida nunca con la de un RUT). */
create or replace function huella_uid(p_uid text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select encode(hmac('uid:' || uid_normalizado(p_uid), clave_rut(), 'sha256'), 'hex')
$$;

/**
 * Asocia una tarjeta a una persona. Si la tarjeta ya era de esa persona, la reactiva; si es
 * de otra, falla. Solo con la clave secreta del servidor (scripts/equipo.mjs tarjeta) o admin.
 */
create or replace function enrolar_tarjeta(p_persona uuid, p_uid text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  h text;
  c credenciales;
begin
  if not (es_servicio() or mi_rol() = 'admin') then perform falla('sin_permiso'); end if;
  if uid_normalizado(p_uid) is null then perform falla('uid_invalido'); end if;
  if not exists (select 1 from personas where id = p_persona) then perform falla('persona_inexistente'); end if;
  h := huella_uid(p_uid);
  select * into c from credenciales where huella_uid = h;
  if c.id is not null and c.persona_id <> p_persona then perform falla('tarjeta_en_uso'); end if;
  if c.id is not null then
    update credenciales set estado = 'activa', baja_at = null where id = c.id;
    return c.id;
  end if;
  insert into credenciales (persona_id, tipo, huella_uid, dispositivo)
  values (p_persona, 'nfc_tarjeta', h, 'Tarjeta por UID')
  returning id into c.id;
  return c.id;
end $$;

/**
 * Registra el acceso de la tarjeta que leyó el lector del terminal. Devuelve lo mismo que
 * vista_acceso().
 */
create or replace function acceso_tarjeta(p_uid text, p_sentido text default 'entrada', p_latencia numeric default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  c credenciales;
  r json;
  aid uuid;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  if uid_normalizado(p_uid) is null then perform falla('uid_invalido'); end if;
  select * into c from credenciales where huella_uid = huella_uid(p_uid) and tipo = 'nfc_tarjeta';
  if c.id is null then perform falla('tarjeta_desconocida'); end if;
  if c.estado <> 'activa' then perform falla('tarjeta_revocada'); end if;

  r := registrar_acceso(c.persona_id, 'nfc', p_sentido, p_latencia);
  aid := (r ->> 'acceso_id')::uuid;
  update accesos set credencial_id = c.id where id = aid;
  update credenciales set ultimo_uso_at = now() where id = c.id;
  return vista_acceso(aid);
end $$;

revoke all on function uid_normalizado(text) from public, anon, authenticated;
revoke all on function huella_uid(text) from public, anon, authenticated;
revoke all on function enrolar_tarjeta(uuid, text) from public, anon;
grant execute on function enrolar_tarjeta(uuid, text) to authenticated, service_role;
revoke all on function acceso_tarjeta(text, text, numeric) from public, anon;
grant execute on function acceso_tarjeta(text, text, numeric) to authenticated;
