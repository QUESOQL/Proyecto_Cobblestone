-- AforoON · validar sin internet (fase 6).
-- Con el turno abierto, el terminal descarga una copia del día (copia_del_dia): reservas de
-- espacio y de máquina, actividades, claves públicas de los QR activos y las tarjetas. Si se
-- corta internet, valida contra esa copia con las mismas reglas que registrar_acceso, guarda
-- cada lectura en una cola y, al volver, la sube con sincronizar_acceso (en_cola = true).
-- Lo que se registra es lo que el guardia vio en pantalla: si dijo "pasa", pasó.
--
-- Tarjetas: credenciales.huella_uid es un HMAC con la clave del servidor, que el terminal no
-- tiene. Para reconocer una tarjeta sin internet se agrega huella_copia, un SHA-256 del UID:
-- el terminal lo calcula al leerla y lo busca en la copia. El UID no es secreto (se puede leer
-- y copiar, ver la 0012), y la copia solo la ve un terminal con turno. Las tarjetas que ya
-- estaban asignadas completan su huella_copia la próxima vez que se leen con internet.

alter table credenciales add column if not exists huella_copia text;
create index if not exists credenciales_huella_copia on credenciales (huella_copia) where huella_copia is not null;

/** Huella de la tarjeta que puede calcular el terminal: SHA-256 de "aforoon-uid:" + UID normalizado. */
create or replace function huella_copia(p_uid text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(digest('aforoon-uid:' || uid_normalizado(p_uid), 'sha256'), 'hex')
$$;

/** Igual que en la 0014, y además guarda la huella para la copia del día. */
create or replace function enrolar_tarjeta(p_persona uuid, p_uid text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  h text;
  c credenciales;
begin
  if not (es_servicio() or es_staff()) then perform falla('sin_permiso'); end if;
  if uid_normalizado(p_uid) is null then perform falla('uid_invalido'); end if;
  if not exists (select 1 from personas where id = p_persona) then perform falla('persona_inexistente'); end if;
  h := huella_uid(p_uid);
  select * into c from credenciales where huella_uid = h;
  if c.id is not null and c.persona_id <> p_persona then perform falla('tarjeta_en_uso'); end if;
  if c.id is not null then
    update credenciales set estado = 'activa', baja_at = null, huella_copia = huella_copia(p_uid) where id = c.id;
    return c.id;
  end if;
  insert into credenciales (persona_id, tipo, huella_uid, huella_copia, dispositivo)
  values (p_persona, 'nfc_tarjeta', h, huella_copia(p_uid), 'Tarjeta por UID')
  returning id into c.id;
  return c.id;
end $$;

/** Igual que en la 0014: la tarjeta que se le quita a otra persona pierde también su huella_copia. */
create or replace function reasignar_tarjeta(p_persona uuid, p_uid text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not (es_servicio() or es_staff()) then perform falla('sin_permiso'); end if;
  if uid_normalizado(p_uid) is null then perform falla('uid_invalido'); end if;
  update credenciales set estado = 'revocada', baja_at = now(), huella_uid = null, huella_copia = null
  where huella_uid = huella_uid(p_uid) and persona_id <> p_persona;
  return enrolar_tarjeta(p_persona, p_uid);
end $$;

/** Igual que en la 0012; de paso completa la huella_copia de las tarjetas asignadas antes. */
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
  update credenciales set ultimo_uso_at = now(), huella_copia = coalesce(huella_copia, huella_copia(p_uid)) where id = c.id;
  return vista_acceso(aid);
end $$;

/** "HH:MM–HH:MM" en hora de Santiago. */
create or replace function horario_santiago(a timestamptz, b timestamptz) returns text
language sql immutable as $$
  select to_char(a at time zone 'America/Santiago', 'HH24:MI') || '–' || to_char(b at time zone 'America/Santiago', 'HH24:MI')
$$;

/**
 * La copia del día para validar sin internet. Solo un terminal con turno abierto (o una
 * persona de recepción o administración). Trae lo mínimo: nombre, documento enmascarado y
 * a qué tiene derecho hoy; nunca el RUT, los UID en claro ni el teléfono.
 */
create or replace function copia_del_dia() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  d date := hoy();
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  perform quien_registra();
  return (
    with
    res as (
      select r.persona_id, r.bloque_id, u.nombre as destino, u.zona_id, r.entrada_at is not null as entro
      from reservas r join unidades u on u.id = r.unidad_id
      where r.dia = d and r.estado <> 'cancelada'
    ),
    maq as (
      select rm.persona_id, rm.inicio, rm.fin, m.nombre as destino, rm.entrada_at is not null as entro,
        estado_capacitacion(rm.persona_id, m.tipo_capacitacion) = 'aprobada' as capacitada
      from reservas_maquina rm join maquinas m on m.id = rm.maquina_id
      where rm.estado = 'confirmada' and (rm.inicio at time zone 'America/Santiago')::date = d
    ),
    act as (
      select i.persona_id, c.id, c.titulo, u.nombre as lugar, c.inicio, c.fin, i.estado,
        case when i.estado = 'espera' then puesto_espera(c.id, i.persona_id) end as puesto
      from inscripciones_charla i join charlas c on c.id = i.charla_id join unidades u on u.id = c.unidad_id
      where c.estado = 'programada' and i.estado in ('inscrita', 'excepcional', 'espera')
        and (c.inicio at time zone 'America/Santiago')::date = d
    ),
    qr as (select codigo, persona_id, clave_publica, ultimo_t from credenciales where tipo = 'qr_clave' and estado = 'activa'),
    tar as (select huella_copia, persona_id from credenciales where tipo = 'nfc_tarjeta' and estado = 'activa' and huella_copia is not null),
    quienes as (
      select persona_id from res union select persona_id from maq union select persona_id from act
      union select persona_id from qr union select persona_id from tar
    )
    select json_build_object(
      'generada_at', now(),
      'servidor_ms', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
      'reloj', reloj(),
      'bloques', (select json_agg(json_build_object('id', id, 'inicio', to_char(inicio, 'HH24:MI'), 'fin', to_char(fin, 'HH24:MI')) order by inicio) from bloques),
      'reservas', coalesce((select json_agg(row_to_json(res)) from res), '[]'::json),
      'maquinas', coalesce((select json_agg(json_build_object('persona_id', persona_id, 'destino', destino, 'inicio', inicio, 'fin', fin,
        'horario', horario_santiago(inicio, fin), 'entro', entro, 'capacitada', capacitada)) from maq), '[]'::json),
      'actividades', coalesce((select json_agg(json_build_object('persona_id', persona_id, 'id', id, 'titulo', titulo, 'lugar', lugar,
        'inicio', inicio, 'fin', fin, 'horario', horario_santiago(inicio, fin), 'estado', estado, 'puesto', puesto)) from act), '[]'::json),
      'qr', coalesce((select json_agg(json_build_object('cid', codigo, 'persona_id', persona_id, 'clave', clave_publica, 'ultimo_t', ultimo_t)) from qr), '[]'::json),
      'tarjetas', coalesce((select json_agg(json_build_object('huella', huella_copia, 'persona_id', persona_id)) from tar), '[]'::json),
      'personas', coalesce((select json_agg(persona_vista(p)) from personas p where p.id in (select persona_id from quienes)), '[]'::json)
    )
  );
end $$;

/**
 * Sube un acceso que el terminal validó sin internet. p_id lo genera el terminal: si ya se
 * subió, no se repite. Aplica lo mismo que registrar_acceso a la hora en que ocurrió (marca la
 * reserva, la entrada a la máquina o la asistencia; cancela la reserva de máquina por retraso)
 * y deja el acceso con en_cola = true a nombre del turno abierto.
 */
create or replace function sincronizar_acceso(
  p_id uuid,
  p_persona uuid,
  p_metodo text,
  p_sentido text,
  p_resultado text,
  p_ocurrido_at timestamptz,
  p_latencia numeric default null,
  p_cid text default null,
  p_t bigint default null,
  p_huella text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  autor uuid;
  t timestamptz := p_ocurrido_at;
  d date := (p_ocurrido_at at time zone 'America/Santiago')::date;
  hl time := (p_ocurrido_at at time zone 'America/Santiago')::time;
  res reservas;
  maq reservas_maquina;
  act charlas;
  cred uuid;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  autor := quien_registra();
  if p_id is null then perform falla('datos_invalidos'); end if;
  if exists (select 1 from accesos where id = p_id) then return 'repetido'; end if;
  if p_metodo not in ('nfc', 'qr', 'rut') or p_sentido not in ('entrada', 'salida')
    or p_resultado not in ('aprobado', 'sin_reserva', 'no_enrolado', 'excepcion', 'sin_capacitacion', 'atrasado')
    or (p_resultado = 'excepcion' and p_sentido <> 'entrada') then
    perform falla('datos_invalidos');
  end if;
  if t is null or t > ahora() + interval '5 minutes' or t < ahora() - interval '36 hours' then perform falla('fuera_de_plazo'); end if;
  if not exists (select 1 from personas where id = p_persona) then perform falla('persona_inexistente'); end if;

  if p_resultado = 'aprobado' then
    select r.* into res
    from reservas r join bloques b on b.id = r.bloque_id
    where r.persona_id = p_persona and r.dia = d and r.estado <> 'cancelada' and hl >= b.inicio and hl < b.fin
    limit 1;
    if p_sentido = 'entrada' then
      select c.* into act
      from charlas c join inscripciones_charla i on i.charla_id = c.id
      where i.persona_id = p_persona and i.estado in ('inscrita', 'excepcional') and c.estado = 'programada'
        and t >= c.inicio - make_interval(mins => minutos_antes_actividad()) and t < c.fin
      order by c.inicio limit 1;
      if res.id is null and act.id is null then
        select * into maq from reservas_maquina
        where persona_id = p_persona and estado = 'confirmada' and t >= inicio - interval '1 hour' and t < fin
        order by inicio limit 1;
      end if;
    end if;

    if res.id is not null then
      update reservas set
        entrada_at = case when p_sentido = 'entrada' then coalesce(entrada_at, t) else entrada_at end,
        salida_at = case when p_sentido = 'salida' then t else salida_at end,
        metodo = coalesce(metodo, p_metodo),
        estado = 'completada'
      where id = res.id;
    elsif maq.id is not null then
      update reservas_maquina set entrada_at = coalesce(entrada_at, t) where id = maq.id;
    end if;
    if act.id is not null then
      update inscripciones_charla set asistencia = 'asistio', asistencia_at = coalesce(asistencia_at, t)
      where charla_id = act.id and persona_id = p_persona and asistencia is distinct from 'asistio';
    end if;
  elsif p_resultado = 'atrasado' then
    select * into maq from reservas_maquina
    where persona_id = p_persona and estado = 'confirmada' and entrada_at is null
      and t >= inicio - interval '1 hour' and t < fin and t > inicio + make_interval(mins => minutos_atraso())
    order by inicio limit 1;
    if maq.id is not null then
      update reservas_maquina set estado = 'cancelada', motivo_cancelacion = 'atraso' where id = maq.id;
    end if;
  end if;

  if p_cid is not null then
    -- El código ya se usó en la puerta: no vale de nuevo en línea.
    update credenciales set ultimo_t = greatest(ultimo_t, coalesce(p_t, 0)), ultimo_uso_at = greatest(coalesce(ultimo_uso_at, t), t)
    where codigo = p_cid and tipo = 'qr_clave' and persona_id = p_persona
    returning id into cred;
  elsif p_huella is not null then
    update credenciales set ultimo_uso_at = greatest(coalesce(ultimo_uso_at, t), t)
    where huella_copia = p_huella and tipo = 'nfc_tarjeta' and persona_id = p_persona
    returning id into cred;
  end if;

  insert into accesos (id, persona_id, reserva_id, reserva_maquina_id, charla_id, sentido, resultado, metodo, latencia,
    en_cola, registrado_por, terminal_id, ocurrido_at, credencial_id)
  values (p_id, p_persona, res.id, maq.id, case when p_resultado = 'aprobado' then act.id end, p_sentido, p_resultado, p_metodo, p_latencia,
    true, autor, mi_terminal(), t, cred);
  return 'registrado';
end $$;

-- ------------------------------------------------------------------ permisos

revoke all on function huella_copia(text) from public, anon, authenticated;
revoke all on function horario_santiago(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function copia_del_dia() from public, anon;
grant execute on function copia_del_dia() to authenticated;
revoke all on function sincronizar_acceso(uuid, uuid, text, text, text, timestamptz, numeric, text, bigint, text) from public, anon;
grant execute on function sincronizar_acceso(uuid, uuid, text, text, text, timestamptz, numeric, text, bigint, text) to authenticated;
