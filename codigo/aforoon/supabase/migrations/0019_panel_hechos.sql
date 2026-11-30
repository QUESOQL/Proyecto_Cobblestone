-- AforoON · panel de administración en tres pantallas (Hoy, Tendencias y Reporte).
-- La base entrega los hechos de un periodo en filas compactas (listas en vez de objetos) y sin
-- nombres; el panel calcula las cifras en el navegador con las mismas funciones que usa la
-- demo (src/lib/metricas). Los nombres solo llegan con vivo_admin(), limitados a quienes
-- tienen algo hoy, para las listas en las que el administrador tiene que actuar.

/** Minutos desde medianoche en Santiago. */
create or replace function minuto_santiago(t timestamptz) returns int
language sql immutable as $$
  select (extract(hour from t at time zone 'America/Santiago') * 60 + extract(minute from t at time zone 'America/Santiago'))::int
$$;

/**
 * Hechos de p_desde a p_hasta (máximo 200 días), solo para administración. Cada lista trae
 * filas en un orden fijo (ver src/lib/metricas/hechos.ts, decodificar):
 *   personas      [id, segmento, motivo, origen, con_cuenta, pais, alta, verificada]
 *   reservas      [persona, unidad, dia, bloque, estado, entrada_min, salida_min, creada, metodo]
 *   accesos       [persona, dia, minuto, sentido, resultado, metodo, latencia, en_cola, terminal, turno]
 *   maquinas      [id, nombre, tipo_capacitacion, espacio, estado]
 *   usos          [persona, maquina, dia, inicio_min, horas, estado, motivo_cancelacion, entro]
 *   actividades   [id, titulo, tipo, lugar, dia, inicio_min, fin_min, capacidad, estado]
 *   inscripciones [actividad, persona, estado, asistencia, subio_de_espera]
 *   sesiones      [id, tipo, dia, inicio, fin, lugar, capacidad]
 *   capacitados   [sesion, persona, asistio, aprobada, aprobada_dia, vence]
 *   por_vencer    [tipo, persona, vence]  (habilitaciones que vencen en los próximos 30 días)
 */
create or replace function hechos_panel(p_desde date, p_hasta date) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then perform falla('sin_permiso'); end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 200 then perform falla('periodo_invalido'); end if;
  return json_build_object(
    'reloj', reloj(),
    'desde', p_desde,
    'hasta', p_hasta,
    'zonas', (select json_agg(json_build_array(id, nombre) order by id) from zonas),
    'unidades', (select json_agg(json_build_array(id, zona_id, nombre, capacidad, exclusiva) order by id) from unidades),
    'bloques', (select json_agg(json_build_array(id, to_char(inicio, 'HH24:MI'), to_char(fin, 'HH24:MI')) order by inicio) from bloques),
    'personas', coalesce((
      select json_agg(json_build_array(p.id, p.segmento, nullif(p.motivo, ''), p.origen, p.user_id is not null,
        case when p.documento_tipo not in ('rut', 'ninguno') then p.documento_pais end, (p.creada_at at time zone 'America/Santiago')::date, p.verificada))
      from personas p where p.rol = 'vecino'
    ), '[]'::json),
    'reservas', coalesce((
      select json_agg(json_build_array(r.persona_id, r.unidad_id, r.dia, r.bloque_id, r.estado,
        minuto_santiago(r.entrada_at), minuto_santiago(r.salida_at), (r.creada_at at time zone 'America/Santiago')::date, r.metodo))
      from reservas r where r.dia between p_desde and p_hasta
    ), '[]'::json),
    'accesos', coalesce((
      select json_agg(json_build_array(a.persona_id, (a.ocurrido_at at time zone 'America/Santiago')::date, minuto_santiago(a.ocurrido_at),
        a.sentido, a.resultado, a.metodo, a.latencia, a.en_cola, t.nombre, tu.id) order by a.ocurrido_at)
      from accesos a
      left join terminales t on t.id = a.terminal_id
      left join turnos tu on tu.terminal_id = a.terminal_id and a.ocurrido_at >= tu.inicio and (tu.fin is null or a.ocurrido_at < tu.fin)
      where a.ocurrido_at >= en_santiago(p_desde, time '00:00') and a.ocurrido_at < en_santiago(p_hasta + 1, time '00:00')
    ), '[]'::json),
    'maquinas', (select json_agg(json_build_array(id, nombre, tipo_capacitacion, espacio_id, estado) order by id) from maquinas),
    'usos', coalesce((
      select json_agg(json_build_array(rm.persona_id, rm.maquina_id, (rm.inicio at time zone 'America/Santiago')::date, minuto_santiago(rm.inicio),
        rm.horas, rm.estado, rm.motivo_cancelacion, rm.entrada_at is not null))
      from reservas_maquina rm
      where (rm.inicio at time zone 'America/Santiago')::date between p_desde and p_hasta
    ), '[]'::json),
    'actividades', coalesce((
      select json_agg(json_build_array(c.id, c.titulo, c.tipo, u.nombre, c.dia, minuto_santiago(c.inicio), minuto_santiago(c.fin), c.capacidad, c.estado))
      from charlas c join unidades u on u.id = c.unidad_id where c.dia between p_desde and p_hasta
    ), '[]'::json),
    'inscripciones', coalesce((
      select json_agg(json_build_array(i.charla_id, i.persona_id, i.estado, i.asistencia, i.promovida_at is not null))
      from inscripciones_charla i join charlas c on c.id = i.charla_id where c.dia between p_desde and p_hasta
    ), '[]'::json),
    'sesiones', coalesce((
      select json_agg(json_build_array(s.id, s.tipo_id, s.dia, to_char(s.inicio, 'HH24:MI'), to_char(s.fin, 'HH24:MI'), s.lugar, s.capacidad))
      from sesiones_capacitacion s where s.dia between p_desde and p_hasta
    ), '[]'::json),
    'capacitados', coalesce((
      select json_agg(json_build_array(i.sesion_id, i.persona_id, i.asistio, i.aprobada, (i.aprobada_at at time zone 'America/Santiago')::date,
        (i.vence_at at time zone 'America/Santiago')::date))
      from inscripciones_capacitacion i join sesiones_capacitacion s on s.id = i.sesion_id where s.dia between p_desde and p_hasta
    ), '[]'::json),
    'por_vencer', coalesce((
      select json_agg(json_build_array(s.tipo_id, i.persona_id, (i.vence_at at time zone 'America/Santiago')::date))
      from inscripciones_capacitacion i join sesiones_capacitacion s on s.id = i.sesion_id
      where i.aprobada and i.vence_at between now() and now() + interval '30 days'
    ), '[]'::json)
  );
end $$;

/**
 * Lo que el panel de Hoy necesita además de los hechos: nombre y avatar de quienes tienen
 * algo hoy (reserva, acceso, actividad o capacitación) o una máquina en los próximos dos días,
 * y el estado de los terminales. Sin documento, teléfono ni correo.
 */
create or replace function vivo_admin() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  d date := hoy();
begin
  if not es_admin() then perform falla('sin_permiso'); end if;
  return json_build_object(
    'generado_at', now(),
    'fichas', coalesce((
      select json_agg(json_build_array(p.id, p.nombre, p.tono))
      from personas p where p.id in (
        select persona_id from reservas where dia = d
        union select persona_id from accesos where ocurrido_at >= en_santiago(d, time '00:00')
        union select persona_id from reservas_maquina where (inicio at time zone 'America/Santiago')::date between d and d + 2
        union select i.persona_id from inscripciones_charla i join charlas c on c.id = i.charla_id where c.dia = d
        union select i.persona_id from inscripciones_capacitacion i join sesiones_capacitacion s on s.id = i.sesion_id where s.dia = d
      )
    ), '[]'::json),
    'terminales', coalesce((
      select json_agg(json_build_object('nombre', t.nombre, 'ultimo_latido', t.ultimo_latido,
        'turno', (select pe.nombre from turnos tu join personas pe on pe.id = tu.persona_id where tu.terminal_id = t.id and tu.fin is null limit 1),
        'ultimo_acceso', (select max(a.ocurrido_at) from accesos a where a.terminal_id = t.id)) order by t.nombre)
      from terminales t where t.activo
    ), '[]'::json)
  );
end $$;

/** El terminal avisa que sigue en línea (cada minuto, desde /recepcion). */
create or replace function latido_terminal() returns void
language sql security definer set search_path = public as $$
  update terminales set ultimo_latido = now() where id = mi_terminal()
$$;

revoke all on function latido_terminal() from public, anon;
grant execute on function latido_terminal() to authenticated;
revoke all on function minuto_santiago(timestamptz) from public, anon, authenticated;
revoke all on function hechos_panel(date, date) from public, anon;
grant execute on function hechos_panel(date, date) to authenticated;
revoke all on function vivo_admin() from public, anon;
grant execute on function vivo_admin() to authenticated;
