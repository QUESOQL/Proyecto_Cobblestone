-- AforoON · inscripción presencial, lista de espera y asistencia (etapa 4 de las mejoras).
-- Cada inscripción guarda su estado: inscrita (tiene cupo), espera (en la fila, por orden de
-- llegada), cancelada (se bajó o la bajaron) o excepcional (entró sin cupo, por decisión de
-- recepción). Cuando se libera un cupo (alguien cancela o sube el cupo), la primera de la
-- fila pasa a inscrita sola. Recepción inscribe a cualquier persona, también sin cuenta, y
-- marca quién asistió; el panel ve el resultado: asistió, no asistió, canceló o excepcional.

alter table inscripciones_charla
  add column if not exists estado text not null default 'inscrita' check (estado in ('inscrita', 'espera', 'cancelada', 'excepcional')),
  add column if not exists origen text not null default 'app' check (origen in ('app', 'recepcion')),
  add column if not exists asistencia text check (asistencia in ('asistio', 'no_asistio')),
  add column if not exists asistencia_at timestamptz,
  add column if not exists promovida_at timestamptz,
  add column if not exists cancelada_at timestamptz;
create index if not exists inscripciones_por_estado on inscripciones_charla (charla_id, estado, creada_at);

/** Cupos tomados: solo las inscritas (la fila de espera y las excepcionales no ocupan cupo). */
create or replace function cupos_tomados(p_charla text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from inscripciones_charla where charla_id = p_charla and estado = 'inscrita'
$$;

/**
 * Pasa a inscritas a las primeras de la fila mientras haya cupo, si la actividad sigue
 * programada y no ha empezado. Devuelve cuántas subieron. Quien llama ya bloqueó la actividad.
 */
create or replace function promover_espera(p_charla text) returns int
language plpgsql security definer set search_path = public as $$
declare
  c charlas;
  libres int;
  n int := 0;
begin
  select * into c from charlas where id = p_charla;
  if c.id is null or c.estado <> 'programada' or c.inicio <= ahora() then return 0; end if;
  libres := c.capacidad - cupos_tomados(p_charla);
  if libres <= 0 then return 0; end if;
  with primeras as (
    select persona_id from inscripciones_charla
    where charla_id = p_charla and estado = 'espera'
    order by creada_at, persona_id limit libres
  )
  update inscripciones_charla i set estado = 'inscrita', promovida_at = now()
  from primeras p where i.charla_id = p_charla and i.persona_id = p.persona_id;
  get diagnostics n = row_count;
  return n;
end $$;

/** Puesto en la fila de espera (1 = la siguiente en subir), o nulo si no está esperando. */
create or replace function puesto_espera(p_charla text, p_persona uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when e.estado = 'espera' then (
    select count(*)::int from inscripciones_charla o
    where o.charla_id = p_charla and o.estado = 'espera' and (o.creada_at, o.persona_id) <= (e.creada_at, e.persona_id)
  ) end
  from inscripciones_charla e where e.charla_id = p_charla and e.persona_id = p_persona
$$;

/** Una actividad vista por una persona: su estado y su puesto en la fila. */
create or replace function actividad_vista_para(c charlas, p_persona uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', c.id, 'tipo', c.tipo, 'titulo', c.titulo, 'descripcion', c.descripcion, 'tema', c.tema,
    'responsable', coalesce(nullif(c.responsable, ''), (select nombre from capacitadores where id = c.capacitador_id), ''),
    'unidad_id', c.unidad_id, 'lugar', (select nombre from unidades where id = c.unidad_id),
    'inicio', c.inicio, 'fin', c.fin, 'capacidad', c.capacidad,
    'gratuita', c.gratuita, 'precio', c.precio, 'requisitos', c.requisitos,
    'estado', c.estado, 'motivo_cancelacion', c.motivo_cancelacion,
    'inscritos', cupos_tomados(c.id),
    'en_espera', (select count(*) from inscripciones_charla i where i.charla_id = c.id and i.estado = 'espera')::int,
    'inscrito', exists (select 1 from inscripciones_charla i where i.charla_id = c.id and i.persona_id = p_persona and i.estado in ('inscrita', 'excepcional')),
    'mi_estado', (select i.estado from inscripciones_charla i where i.charla_id = c.id and i.persona_id = p_persona and i.estado <> 'cancelada'),
    'puesto', puesto_espera(c.id, p_persona)
  )
$$;
revoke all on function actividad_vista_para(charlas, uuid) from public, anon, authenticated;

create or replace function actividad_vista(c charlas) returns json
language sql stable security definer set search_path = public as $$
  select actividad_vista_para(c, yo())
$$;

/** Para recepción: las próximas actividades, vistas desde una persona (inscrita, en espera…). */
create or replace function actividades_persona(p_persona uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg(actividad_vista_para(c, p_persona) order by c.inicio)
    from charlas c where c.fin > ahora() and c.inicio < ahora() + interval '60 days'
  ), '[]'::json);
end $$;
grant execute on function actividades_persona(uuid) to authenticated;

/** Para el panel: igual que en la 0015, más el resultado de la asistencia marcada. */
create or replace function actividades_admin(p_desde date, p_hasta date) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg((actividad_vista(c)::jsonb || jsonb_build_object(
      'asistieron', r.asistieron, 'no_asistieron', r.no_asistieron, 'cancelaron', r.cancelaron,
      'excepcionales', r.excepcionales, 'sin_marcar', r.sin_marcar,
      -- Presentes: con cupo que asistieron más las excepcionales. La asistencia marcada en la
      -- lista manda; las charlas antiguas de la demo traen la suya.
      'asistentes', case when r.marcadas > 0 then r.asistieron + r.excepcionales else c.asistentes end,
      'nota', c.nota
    ))::json order by c.inicio)
    from charlas c
    cross join lateral (
      select
        count(*) filter (where i.estado = 'inscrita' and i.asistencia = 'asistio')::int as asistieron,
        count(*) filter (where i.estado = 'inscrita' and i.asistencia = 'no_asistio')::int as no_asistieron,
        count(*) filter (where i.estado = 'cancelada')::int as cancelaron,
        count(*) filter (where i.estado = 'excepcional')::int as excepcionales,
        count(*) filter (where i.estado = 'inscrita' and i.asistencia is null)::int as sin_marcar,
        count(*) filter (where i.asistencia is not null)::int as marcadas
      from inscripciones_charla i where i.charla_id = c.id
    ) r
    where c.inicio >= en_santiago(p_desde, time '00:00') and c.inicio < en_santiago(p_hasta + 1, time '00:00')
  ), '[]'::json);
end $$;

/**
 * La lista de una actividad: primero quienes tienen cupo y las excepcionales (por orden de
 * inscripción), después la fila de espera con su puesto y al final quienes cancelaron.
 */
create or replace function inscritos_actividad(p_id text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg((persona_vista(p)::jsonb || jsonb_build_object(
      'inscrita_at', i.creada_at, 'estado', i.estado, 'origen', i.origen, 'asistencia', i.asistencia,
      'puesto', puesto_espera(i.charla_id, i.persona_id), 'promovida', i.promovida_at is not null
    ))::json order by case i.estado when 'inscrita' then 0 when 'excepcional' then 1 when 'espera' then 2 else 3 end, i.creada_at, i.persona_id)
    from inscripciones_charla i join personas p on p.id = i.persona_id
    where i.charla_id = p_id
  ), '[]'::json);
end $$;

/** Cupos para la app sin sesión (0002): ahora cuentan solo las inscritas. */
create or replace function inscritos_charlas() returns table (charla_id text, inscritos int)
language sql stable security definer set search_path = public as $$
  select c.id, (count(i.persona_id) filter (where i.estado = 'inscrita'))::int
  from charlas c left join inscripciones_charla i on i.charla_id = c.id group by c.id
$$;

/**
 * Inscribe a una persona (la usan la app y recepción). Con cupo queda inscrita; sin cupo, al
 * final de la fila de espera. Si ya estaba inscrita o esperando, no cambia nada. Devuelve el
 * estado en que quedó.
 */
create or replace function inscribir_en(p_charla text, p_persona uuid, p_origen text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c charlas;
  actual text;
  nuevo text;
begin
  -- Bloquea la actividad: dos personas por el último cupo se atienden una tras otra.
  select * into c from charlas where id = p_charla for update;
  if c.id is null then perform falla('charla_inexistente'); end if;
  if c.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
  if c.inicio <= ahora() then perform falla('actividad_comenzada'); end if;
  select estado into actual from inscripciones_charla where charla_id = p_charla and persona_id = p_persona;
  if actual in ('inscrita', 'espera', 'excepcional') then return actual; end if;

  perform promover_espera(p_charla);  -- por si quedó un cupo libre con gente esperando
  nuevo := case when cupos_tomados(p_charla) < c.capacidad
                 and not exists (select 1 from inscripciones_charla where charla_id = p_charla and estado = 'espera')
            then 'inscrita' else 'espera' end;
  -- Quien vuelve después de cancelar entra al final de la fila, como cualquiera.
  insert into inscripciones_charla (charla_id, persona_id, estado, origen, creada_at)
  values (p_charla, p_persona, nuevo, p_origen, now())
  on conflict (charla_id, persona_id) do update set
    estado = excluded.estado, origen = excluded.origen, creada_at = excluded.creada_at,
    asistencia = null, asistencia_at = null, promovida_at = null, cancelada_at = null;
  return nuevo;
end $$;
revoke all on function inscribir_en(text, uuid, text) from public, anon, authenticated;

/** Baja (la usan la app y recepción): hasta que empieza. El cupo pasa a la primera de la fila. */
create or replace function bajar_de(p_charla text, p_persona uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from charlas where id = p_charla for update;
  if exists (select 1 from charlas where id = p_charla and inicio <= ahora() and estado = 'programada') then
    perform falla('actividad_comenzada');
  end if;
  update inscripciones_charla set estado = 'cancelada', cancelada_at = now(), asistencia = null, asistencia_at = null
  where charla_id = p_charla and persona_id = p_persona and estado in ('inscrita', 'espera');
  perform promover_espera(p_charla);
end $$;
revoke all on function bajar_de(text, uuid) from public, anon, authenticated;

-- La app: cambia el tipo de respuesta (antes void), por eso se reemplaza.
drop function if exists inscribir_charla(text);
create function inscribir_charla(p_charla text) returns text
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := yo();
begin
  if pid is null then perform falla('sin_enrolar'); end if;
  return inscribir_en(p_charla, pid, 'app');
end $$;
revoke all on function inscribir_charla(text) from public, anon;
grant execute on function inscribir_charla(text) to authenticated;

create or replace function salir_charla(p_charla text) returns void
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := yo();
begin
  if pid is null then perform falla('sin_enrolar'); end if;
  perform bajar_de(p_charla, pid);
end $$;

/** Recepción inscribe a una persona (con o sin cuenta). */
create or replace function inscribir_persona(p_charla text, p_persona uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  if not exists (select 1 from personas where id = p_persona) then perform falla('persona_inexistente'); end if;
  return inscribir_en(p_charla, p_persona, 'recepcion');
end $$;
grant execute on function inscribir_persona(text, uuid) to authenticated;

/** Recepción da de baja a una persona (o la saca de la fila de espera). */
create or replace function quitar_inscripcion(p_charla text, p_persona uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  perform bajar_de(p_charla, p_persona);
end $$;
grant execute on function quitar_inscripcion(text, uuid) to authenticated;

/** Desde cuándo se pasa la lista: una hora antes del inicio. */
create or replace function lista_abierta(c charlas) returns boolean
language sql stable as $$ select ahora() >= c.inicio - interval '1 hour' $$;

/**
 * Marca si una persona con cupo (o excepcional) asistió: verdadero, falso o nulo para
 * desmarcar. Desde una hora antes del inicio; después se puede corregir.
 */
create or replace function asistencia_actividad(p_charla text, p_persona uuid, p_asistio boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  c charlas;
  est text;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  select * into c from charlas where id = p_charla;
  if c.id is null then perform falla('charla_inexistente'); end if;
  if c.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
  if not lista_abierta(c) then perform falla('lista_cerrada'); end if;
  select estado into est from inscripciones_charla where charla_id = p_charla and persona_id = p_persona for update;
  if est is null or est not in ('inscrita', 'excepcional') then perform falla('sin_inscripcion'); end if;
  if est = 'excepcional' and p_asistio is distinct from true then
    -- Quitarle la asistencia a una excepcional es deshacer la excepción.
    delete from inscripciones_charla where charla_id = p_charla and persona_id = p_persona;
    return;
  end if;
  update inscripciones_charla set
    asistencia = case when p_asistio then 'asistio' when not p_asistio then 'no_asistio' end,
    asistencia_at = case when p_asistio is null then null else now() end
  where charla_id = p_charla and persona_id = p_persona;
end $$;
grant execute on function asistencia_actividad(text, uuid, boolean) to authenticated;

/**
 * Deja entrar a la actividad a alguien sin cupo (en la fila, sin inscribir o que había
 * cancelado): queda como excepcional y con asistencia. Desde una hora antes hasta el término.
 */
create or replace function asistencia_excepcional(p_charla text, p_persona uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c charlas;
  est text;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  select * into c from charlas where id = p_charla for update;
  if c.id is null then perform falla('charla_inexistente'); end if;
  if c.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
  if not lista_abierta(c) then perform falla('lista_cerrada'); end if;
  if c.fin <= ahora() then perform falla('actividad_terminada'); end if;
  if not exists (select 1 from personas where id = p_persona) then perform falla('persona_inexistente'); end if;
  select estado into est from inscripciones_charla where charla_id = p_charla and persona_id = p_persona;
  if est = 'inscrita' then perform falla('ya_inscrita'); end if;
  insert into inscripciones_charla (charla_id, persona_id, estado, origen, asistencia, asistencia_at)
  values (p_charla, p_persona, 'excepcional', 'recepcion', 'asistio', now())
  on conflict (charla_id, persona_id) do update set
    estado = 'excepcional', origen = 'recepcion', asistencia = 'asistio', asistencia_at = now(), cancelada_at = null;
end $$;
grant execute on function asistencia_excepcional(text, uuid) to authenticated;

/** Al cierre: quienes tenían cupo y no se marcaron quedan como no asistió. Devuelve cuántas. */
create or replace function cerrar_asistencia(p_charla text) returns int
language plpgsql security definer set search_path = public as $$
declare
  c charlas;
  n int;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  select * into c from charlas where id = p_charla;
  if c.id is null then perform falla('charla_inexistente'); end if;
  if c.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
  if not lista_abierta(c) then perform falla('lista_cerrada'); end if;
  update inscripciones_charla set asistencia = 'no_asistio', asistencia_at = now()
  where charla_id = p_charla and estado = 'inscrita' and asistencia is null;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function cerrar_asistencia(text) to authenticated;

/**
 * Igual que en la 0015, salvo dos cosas: el cupo no puede quedar bajo las inscritas (la fila
 * de espera no cuenta) y, si sube, la primera de la fila pasa a inscrita.
 */
create or replace function guardar_actividad(p_id text, p_datos jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  actual charlas;
  v_titulo text := trim(coalesce(p_datos ->> 'titulo', ''));
  v_tipo text := coalesce(nullif(p_datos ->> 'tipo', ''), 'charla');
  v_unidad text := p_datos ->> 'unidad_id';
  v_inicio timestamptz;
  v_fin timestamptz;
  v_cap int;
  v_sala int;
  v_id text;
  v_reservas int;
begin
  if not es_admin() then perform falla('sin_permiso'); end if;
  begin
    v_inicio := (p_datos ->> 'inicio')::timestamptz;
    v_fin := (p_datos ->> 'fin')::timestamptz;
    v_cap := (p_datos ->> 'capacidad')::int;
  exception when others then
    perform falla('datos_invalidos');
  end;
  if v_titulo = '' then perform falla('titulo_vacio'); end if;
  if v_tipo not in ('charla', 'taller', 'curso', 'otro') then perform falla('tipo_invalido'); end if;
  if v_inicio is null or v_fin is null or v_fin <= v_inicio then perform falla('horario_invalido'); end if;
  if v_fin - v_inicio > interval '12 hours' then perform falla('horario_invalido'); end if;
  select capacidad into v_sala from unidades where id = v_unidad;
  if v_sala is null then perform falla('sala_inexistente'); end if;
  if v_cap is null or v_cap < 1 then perform falla('capacidad_invalida'); end if;
  -- Salas de grupo: el cupo no pasa su capacidad. Las de uso exclusivo (capacidad 1) se ocupan enteras.
  if v_sala > 1 and v_cap > v_sala then perform falla('capacidad_sala'); end if;

  if p_id is not null then
    select * into actual from charlas where id = p_id for update;
    if actual.id is null then perform falla('actividad_inexistente'); end if;
    if actual.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
    if v_cap < cupos_tomados(p_id) then perform falla('capacidad_menor_inscritos'); end if;
  else
    if v_inicio < ahora() then perform falla('horario_pasado'); end if;
  end if;

  -- Bloquea la sala mientras se revisa el choque (dos administradores a la vez).
  perform 1 from unidades where id = v_unidad for update;
  if exists (
    select 1 from charlas c
    where c.unidad_id = v_unidad and c.estado = 'programada' and c.id is distinct from p_id
      and c.inicio < v_fin and c.fin > v_inicio
  ) then perform falla('sala_ocupada'); end if;

  if p_id is null then
    insert into charlas (titulo, tipo, descripcion, responsable, unidad_id, inicio, fin, dia, capacidad, gratuita, precio, requisitos, tema, creada_por)
    values (v_titulo, v_tipo, coalesce(p_datos ->> 'descripcion', ''), coalesce(p_datos ->> 'responsable', ''), v_unidad, v_inicio, v_fin,
            (v_inicio at time zone 'America/Santiago')::date, v_cap, coalesce((p_datos ->> 'gratuita')::boolean, true),
            coalesce(p_datos ->> 'precio', ''), coalesce(p_datos ->> 'requisitos', ''), coalesce(p_datos ->> 'tema', ''), yo())
    returning id into v_id;
  else
    update charlas set
      titulo = v_titulo, tipo = v_tipo, descripcion = coalesce(p_datos ->> 'descripcion', ''),
      responsable = coalesce(p_datos ->> 'responsable', ''), unidad_id = v_unidad,
      bloque_id = null, inicio = v_inicio, fin = v_fin, capacidad = v_cap,
      gratuita = coalesce((p_datos ->> 'gratuita')::boolean, true), precio = coalesce(p_datos ->> 'precio', ''),
      requisitos = coalesce(p_datos ->> 'requisitos', ''), tema = coalesce(p_datos ->> 'tema', tema)
    where id = p_id;
    v_id := p_id;
    perform promover_espera(p_id);
  end if;

  select count(*) into v_reservas
  from reservas r join bloques b on b.id = r.bloque_id
  where r.unidad_id = v_unidad and r.estado <> 'cancelada'
    and en_santiago(r.dia, b.inicio) < v_fin and en_santiago(r.dia, b.fin) > v_inicio;
  return json_build_object('id', v_id, 'reservas_en_conflicto', v_reservas);
end $$;

-- Ayudas internas: solo las usan las funciones de arriba.
revoke all on function cupos_tomados(text) from public, anon, authenticated;
revoke all on function promover_espera(text) from public, anon, authenticated;
revoke all on function puesto_espera(text, uuid) from public, anon, authenticated;
