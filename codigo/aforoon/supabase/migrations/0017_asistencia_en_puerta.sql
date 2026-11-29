-- AforoON · asistencia en la puerta (etapa 5 de las mejoras). Quien tiene cupo en una
-- actividad entra al Hub con su QR, su tarjeta o su documento aunque no tenga reserva de
-- espacio, desde 10 minutos antes del inicio hasta el término, y esa misma entrada le marca
-- la asistencia (también si además tenía reserva). Quien está en la lista de espera no pasa
-- solo: el terminal muestra su puesto y el guardia decide si la deja entrar como excepción.

alter table accesos add column if not exists charla_id text references charlas (id) on delete set null;

/** Minutos antes del inicio en que la inscripción ya abre la puerta. */
create or replace function minutos_antes_actividad() returns int language sql immutable as $$ select 10 $$;

/**
 * La actividad por la que una persona puede entrar ahora: con cupo (o excepcional), programada
 * y dentro de su ventana. Si hay más de una, la que empieza primero.
 */
create or replace function actividad_para_entrar(p_persona uuid, p_estados text[] default array['inscrita', 'excepcional']) returns charlas
language sql stable security definer set search_path = public as $$
  select c.* from charlas c join inscripciones_charla i on i.charla_id = c.id
  where i.persona_id = p_persona and i.estado = any (p_estados) and c.estado = 'programada'
    and ahora() >= c.inicio - make_interval(mins => minutos_antes_actividad()) and ahora() < c.fin
  order by c.inicio limit 1
$$;
revoke all on function actividad_para_entrar(uuid, text[]) from public, anon, authenticated;

/**
 * Igual que en la 0006, más las actividades: una inscripción en curso (o por empezar en 10
 * minutos) vale como reserva y, al entrar, deja marcada la asistencia.
 */
create or replace function registrar_acceso(
  p_persona uuid,
  p_metodo text,
  p_sentido text default 'entrada',
  p_latencia numeric default null,
  p_en_cola boolean default false
) returns json
language plpgsql security definer set search_path = public as $$
declare
  per personas;
  res reservas;
  maq reservas_maquina;
  act charlas;
  resultado text := 'aprobado';
  aid uuid;
  t timestamptz := ahora();
  autor uuid;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  autor := quien_registra();
  select * into per from personas where id = p_persona;
  if per.id is null then perform falla('persona_inexistente'); end if;

  select r.* into res
  from reservas r join bloques b on b.id = r.bloque_id
  where r.persona_id = p_persona and r.dia = hoy() and r.estado <> 'cancelada'
    and hora_local() >= b.inicio and hora_local() < b.fin
  limit 1;

  if p_sentido = 'entrada' then
    act := actividad_para_entrar(p_persona);
  end if;

  if res.id is null and act.id is null and p_sentido = 'entrada' then
    select * into maq from reservas_maquina
    where persona_id = p_persona and estado = 'confirmada'
      and t >= inicio - interval '1 hour' and t < fin
    order by inicio limit 1;
  end if;

  if not per.verificada then
    resultado := 'no_enrolado';
  elsif maq.id is not null and maq.entrada_at is null and t > maq.inicio + make_interval(mins => minutos_atraso()) then
    resultado := 'atrasado';
    update reservas_maquina set estado = 'cancelada', motivo_cancelacion = 'atraso' where id = maq.id;
  elsif maq.id is not null and estado_capacitacion(p_persona, (select tipo_capacitacion from maquinas where id = maq.maquina_id)) <> 'aprobada' then
    resultado := 'sin_capacitacion';
  elsif res.id is null and maq.id is null and act.id is null and p_sentido = 'entrada' then
    resultado := 'sin_reserva';
  end if;

  if resultado = 'aprobado' then
    if res.id is not null then
      update reservas set
        entrada_at = case when p_sentido = 'entrada' then t else entrada_at end,
        salida_at = case when p_sentido = 'salida' then t else salida_at end,
        metodo = coalesce(metodo, p_metodo),
        estado = 'completada'
      where id = res.id;
    elsif maq.id is not null then
      update reservas_maquina set entrada_at = t where id = maq.id;
    end if;
    if act.id is not null then
      update inscripciones_charla set asistencia = 'asistio', asistencia_at = coalesce(asistencia_at, t)
      where charla_id = act.id and persona_id = p_persona and asistencia is distinct from 'asistio';
    end if;
  end if;

  insert into accesos (persona_id, reserva_id, reserva_maquina_id, charla_id, sentido, resultado, metodo, latencia, en_cola, registrado_por, terminal_id, ocurrido_at)
  values (p_persona, res.id, maq.id, case when resultado = 'aprobado' then act.id end, p_sentido, resultado, p_metodo, p_latencia, p_en_cola, autor, mi_terminal(), t)
  returning id into aid;

  return json_build_object('acceso_id', aid, 'resultado', resultado, 'reserva_id', res.id, 'reserva_maquina_id', maq.id, 'charla_id', act.id);
end $$;

/**
 * Igual que en la 0007, más dos datos: la actividad por la que entró (y cuya asistencia quedó
 * marcada) y, para "sin reserva", la actividad en cuya lista de espera está y su puesto.
 */
create or replace function vista_acceso(p_acceso uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'acceso_id', a.id,
    'resultado', a.resultado,
    'sentido', a.sentido,
    'metodo', a.metodo,
    'latencia', a.latencia,
    'ocurrido_at', a.ocurrido_at,
    'persona', persona_vista(p),
    'destino', coalesce(u.nombre, m.nombre),
    'detalle_destino', case
      when r.id is not null then to_char(b.inicio, 'HH24:MI') || '–' || to_char(b.fin, 'HH24:MI')
      when rm.id is not null then to_char(rm.inicio at time zone 'America/Santiago', 'HH24:MI') || '–' || to_char(rm.fin at time zone 'America/Santiago', 'HH24:MI')
    end,
    'proxima', (
      select json_build_object('destino', u2.nombre, 'horario', to_char(b2.inicio, 'HH24:MI') || '–' || to_char(b2.fin, 'HH24:MI'))
      from reservas r2 join unidades u2 on u2.id = r2.unidad_id join bloques b2 on b2.id = r2.bloque_id
      where r2.persona_id = a.persona_id and r2.dia = hoy() and r2.estado <> 'cancelada' and b2.inicio > hora_local()
      order by b2.inicio limit 1
    ),
    'actividad', (
      select json_build_object('id', c.id, 'titulo', c.titulo, 'lugar', uc.nombre,
        'horario', to_char(c.inicio at time zone 'America/Santiago', 'HH24:MI') || '–' || to_char(c.fin at time zone 'America/Santiago', 'HH24:MI'))
      from charlas c join unidades uc on uc.id = c.unidad_id where c.id = a.charla_id
    ),
    'espera', case when a.resultado = 'sin_reserva' then (
      select json_build_object('id', c.id, 'titulo', c.titulo, 'puesto', puesto_espera(c.id, a.persona_id),
        'horario', to_char(c.inicio at time zone 'America/Santiago', 'HH24:MI') || '–' || to_char(c.fin at time zone 'America/Santiago', 'HH24:MI'))
      from actividad_para_entrar(a.persona_id, array['espera']) c where c.id is not null
    ) end
  )
  from accesos a
  join personas p on p.id = a.persona_id
  left join reservas r on r.id = a.reserva_id
  left join unidades u on u.id = r.unidad_id
  left join bloques b on b.id = r.bloque_id
  left join reservas_maquina rm on rm.id = a.reserva_maquina_id
  left join maquinas m on m.id = rm.maquina_id
  where a.id = p_acceso and es_staff()
$$;

/** Igual que en la 0016, más cómo llegó cada persona marcada en la puerta (QR, tarjeta o documento). */
create or replace function inscritos_actividad(p_id text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg((persona_vista(p)::jsonb || jsonb_build_object(
      'inscrita_at', i.creada_at, 'estado', i.estado, 'origen', i.origen, 'asistencia', i.asistencia,
      'puesto', puesto_espera(i.charla_id, i.persona_id), 'promovida', i.promovida_at is not null,
      'llego_por', case when i.asistencia = 'asistio' then (
        select a.metodo from accesos a
        where a.charla_id = i.charla_id and a.persona_id = i.persona_id and a.sentido = 'entrada'
        order by a.ocurrido_at, a.registrado_at limit 1
      ) end
    ))::json order by case i.estado when 'inscrita' then 0 when 'excepcional' then 1 when 'espera' then 2 else 3 end, i.creada_at, i.persona_id)
    from inscripciones_charla i join personas p on p.id = i.persona_id
    where i.charla_id = p_id
  ), '[]'::json);
end $$;
