-- AforoON · actividades (etapa 3 de las mejoras): charlas, talleres, cursos y otras.
-- La tabla charlas pasa a guardar cualquier actividad del Hub con su propio horario (inicio y
-- fin, ya no un bloque de 2 h), tipo, descripción, responsable, si es gratuita, requisitos y
-- estado. Administración las crea, edita y cancela; los socios se inscriben desde la app.
-- Las charlas de la demo siguen igual: un disparador calcula inicio y fin desde su bloque.
-- Una actividad ocupa su sala: en ese horario la sala se ve llena y no se puede reservar.

alter table charlas
  add column if not exists tipo text not null default 'charla' check (tipo in ('charla', 'taller', 'curso', 'otro')),
  add column if not exists descripcion text not null default '',
  add column if not exists responsable text not null default '',
  add column if not exists inicio timestamptz,
  add column if not exists fin timestamptz,
  add column if not exists gratuita boolean not null default true,
  add column if not exists precio text not null default '',
  add column if not exists requisitos text not null default '',
  add column if not exists estado text not null default 'programada' check (estado in ('programada', 'cancelada')),
  add column if not exists motivo_cancelacion text,
  add column if not exists cancelada_at timestamptz,
  add column if not exists creada_por uuid references personas (id) on delete set null,
  add column if not exists creada_at timestamptz not null default now();

-- Las actividades nuevas no usan bloque ni capacitador del catálogo.
alter table charlas alter column bloque_id drop not null;
alter table charlas alter column capacitador_id drop not null;
alter table charlas alter column id set default ('act-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

/**
 * Mantiene juntas las dos formas del horario: con bloque (demo), inicio y fin salen del
 * bloque; sin bloque (actividades nuevas), el día sale del inicio.
 */
create or replace function charlas_horario() returns trigger
language plpgsql as $$
begin
  if new.bloque_id is not null and (tg_op = 'INSERT' or new.dia is distinct from old.dia or new.bloque_id is distinct from old.bloque_id or new.inicio is null) then
    select en_santiago(new.dia, b.inicio), en_santiago(new.dia, b.fin) into new.inicio, new.fin from bloques b where b.id = new.bloque_id;
  elsif new.bloque_id is null and new.inicio is not null then
    new.dia := (new.inicio at time zone 'America/Santiago')::date;
  end if;
  return new;
end $$;
drop trigger if exists charlas_horario on charlas;
create trigger charlas_horario before insert or update on charlas for each row execute function charlas_horario();

update charlas set inicio = null where inicio is null;  -- dispara el cálculo en las que ya existen
alter table charlas alter column inicio set not null;
alter table charlas alter column fin set not null;
alter table charlas drop constraint if exists charlas_horario_valido;
alter table charlas add constraint charlas_horario_valido check (fin > inicio);
create index if not exists charlas_por_sala on charlas (unidad_id, inicio) where estado = 'programada';

/** Una actividad en formato para la app o el panel, con sus inscritos. */
create or replace function actividad_vista(c charlas) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', c.id, 'tipo', c.tipo, 'titulo', c.titulo, 'descripcion', c.descripcion, 'tema', c.tema,
    'responsable', coalesce(nullif(c.responsable, ''), (select nombre from capacitadores where id = c.capacitador_id), ''),
    'unidad_id', c.unidad_id, 'lugar', (select nombre from unidades where id = c.unidad_id),
    'inicio', c.inicio, 'fin', c.fin, 'capacidad', c.capacidad,
    'gratuita', c.gratuita, 'precio', c.precio, 'requisitos', c.requisitos,
    'estado', c.estado, 'motivo_cancelacion', c.motivo_cancelacion,
    'inscritos', (select count(*) from inscripciones_charla i where i.charla_id = c.id)::int,
    'inscrito', exists (select 1 from inscripciones_charla i where i.charla_id = c.id and i.persona_id = yo())
  )
$$;

/**
 * Actividades que aún no terminan (también las canceladas, para avisar a quien estaba
 * inscrito), ordenadas por inicio. Pública: la app la muestra con o sin sesión.
 */
create or replace function actividades() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(actividad_vista(c) order by c.inicio), '[]'::json)
  from charlas c where c.fin > ahora() and c.inicio < ahora() + interval '60 days'
$$;
grant execute on function actividades() to anon, authenticated;

/** Para el panel: todas las de un rango de días, con asistencia y nota de las pasadas. */
create or replace function actividades_admin(p_desde date, p_hasta date) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg((actividad_vista(c)::jsonb || jsonb_build_object('asistentes', c.asistentes, 'nota', c.nota))::json order by c.inicio)
    from charlas c
    where c.inicio >= en_santiago(p_desde, time '00:00') and c.inicio < en_santiago(p_hasta + 1, time '00:00')
  ), '[]'::json);
end $$;
grant execute on function actividades_admin(date, date) to authenticated;

/** Quiénes están inscritos en una actividad, en orden de inscripción. */
create or replace function inscritos_actividad(p_id text) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  return coalesce((
    select json_agg((persona_vista(p)::jsonb || jsonb_build_object('inscrita_at', i.creada_at))::json order by i.creada_at)
    from inscripciones_charla i join personas p on p.id = i.persona_id
    where i.charla_id = p_id
  ), '[]'::json);
end $$;
grant execute on function inscritos_actividad(text) to authenticated;

/**
 * Crea (p_id nulo) o edita una actividad. Solo administración. Revisa que la sala exista y
 * tenga lugar, que no choque con otra actividad en la misma sala y que el cupo no quede bajo
 * los ya inscritos. Devuelve el id y cuántas reservas de esa sala caen en su horario (la
 * administración decide qué hacer con ellas; las nuevas ya no se pueden tomar).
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
  v_inscritos int := 0;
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
    select count(*) into v_inscritos from inscripciones_charla where charla_id = p_id;
    if v_cap < v_inscritos then perform falla('capacidad_menor_inscritos'); end if;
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
  end if;

  select count(*) into v_reservas
  from reservas r join bloques b on b.id = r.bloque_id
  where r.unidad_id = v_unidad and r.estado <> 'cancelada'
    and en_santiago(r.dia, b.inicio) < v_fin and en_santiago(r.dia, b.fin) > v_inicio;
  return json_build_object('id', v_id, 'reservas_en_conflicto', v_reservas);
end $$;
grant execute on function guardar_actividad(text, jsonb) to authenticated;

/** Cancela una actividad. Las inscripciones quedan, para que cada persona vea el aviso. */
create or replace function cancelar_actividad(p_id text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then perform falla('sin_permiso'); end if;
  update charlas set estado = 'cancelada', cancelada_at = now(), motivo_cancelacion = nullif(trim(coalesce(p_motivo, '')), '')
  where id = p_id and estado = 'programada';
  if not found then perform falla('actividad_inexistente'); end if;
end $$;
grant execute on function cancelar_actividad(text, text) to authenticated;

/** Inscribirse: solo en actividades programadas que no han empezado, sin pasar el cupo. */
create or replace function inscribir_charla(p_charla text) returns void
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := yo();
  c charlas;
begin
  if pid is null then perform falla('sin_enrolar'); end if;
  -- Bloquea la actividad: dos personas por el último cupo se atienden una tras otra.
  select * into c from charlas where id = p_charla for update;
  if c.id is null then perform falla('charla_inexistente'); end if;
  if c.estado = 'cancelada' then perform falla('actividad_cancelada'); end if;
  if c.inicio <= ahora() then perform falla('actividad_comenzada'); end if;
  if exists (select 1 from inscripciones_charla where charla_id = p_charla and persona_id = pid) then return; end if;
  if (select count(*) from inscripciones_charla where charla_id = p_charla) >= c.capacidad then perform falla('charla_llena'); end if;
  insert into inscripciones_charla (charla_id, persona_id) values (p_charla, pid);
end $$;

/** Cancelar la inscripción: hasta que empieza la actividad. */
create or replace function salir_charla(p_charla text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from charlas where id = p_charla and inicio <= ahora() and estado = 'programada') then
    perform falla('actividad_comenzada');
  end if;
  delete from inscripciones_charla where charla_id = p_charla and persona_id = yo();
end $$;

/** Cupos de la app: una sala con actividad se ve llena en los bloques que la actividad toca. */
create or replace function ocupacion(p_dia date) returns table (unidad_id text, bloque_id text, ocupados int)
language sql stable security definer set search_path = public as $$
  select x.unidad_id, x.bloque_id, max(x.n)::int
  from (
    select r.unidad_id, r.bloque_id, count(*) as n from reservas r
    where r.dia = p_dia and r.estado <> 'cancelada' group by r.unidad_id, r.bloque_id
    union all
    select c.unidad_id, b.id, u.capacidad from charlas c
    join unidades u on u.id = c.unidad_id
    join bloques b on en_santiago(p_dia, b.inicio) < c.fin and en_santiago(p_dia, b.fin) > c.inicio
    where c.estado = 'programada' and c.unidad_id <> 'charlas'
  ) x
  group by x.unidad_id, x.bloque_id
$$;

/** Reservar: igual que en 0002, pero una sala con actividad en ese bloque no se puede tomar. */
create or replace function reservar(p_unidad text, p_dia date, p_bloque text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := yo();
  cap int;
  usados int;
  rid uuid;
begin
  if pid is null then perform falla('sin_enrolar'); end if;
  if p_dia < hoy() or p_dia >= hoy() + ventana_dias() then perform falla('fuera_de_ventana'); end if;
  if not bloque_abierto(p_dia, p_bloque) then perform falla('cerrado'); end if;
  if p_dia = hoy() and (select fin from bloques where id = p_bloque) <= hora_local() then perform falla('bloque_pasado'); end if;

  -- Bloqueo de la unidad: quien llega segundo espera y vuelve a contar (SELECT … FOR UPDATE).
  select capacidad into cap from unidades where id = p_unidad for update;
  if cap is null then perform falla('unidad_inexistente'); end if;

  if p_unidad <> 'charlas' and exists (
    select 1 from charlas c join bloques b on b.id = p_bloque
    where c.unidad_id = p_unidad and c.estado = 'programada'
      and c.inicio < en_santiago(p_dia, b.fin) and c.fin > en_santiago(p_dia, b.inicio)
  ) then perform falla('cupo_agotado'); end if;

  if exists (select 1 from reservas where persona_id = pid and dia = p_dia and bloque_id = p_bloque and estado <> 'cancelada') then
    perform falla('superpuesta');
  end if;
  if reservas_activas(pid) >= max_reservas_activas() then perform falla('limite'); end if;

  select count(*) into usados from reservas where unidad_id = p_unidad and dia = p_dia and bloque_id = p_bloque and estado <> 'cancelada';
  if usados >= cap then perform falla('cupo_agotado'); end if;

  insert into reservas (persona_id, unidad_id, dia, bloque_id) values (pid, p_unidad, p_dia, p_bloque) returning id into rid;
  return rid;
end $$;
