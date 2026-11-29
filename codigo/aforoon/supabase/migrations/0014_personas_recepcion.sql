-- AforoON · personas creadas en recepción (etapa 2 de las mejoras de registro).
-- El guardia puede registrar a una persona sin cuenta, correo ni teléfono (adultos mayores,
-- visitas ocasionales, quien solo necesita una tarjeta), buscarla por nombre, asignarle una
-- tarjeta y, si después crea su cuenta, vincularla. Perfil y cuenta siguen separados:
-- personas.user_id queda vacío hasta que se vincula, y no se crean cuentas falsas.

alter table personas
  add column if not exists origen text not null default 'app' check (origen in ('app', 'recepcion')),
  add column if not exists registrado_por uuid references personas (id) on delete set null;
grant select (origen) on personas to authenticated;

-- Una persona registrada en recepción puede no tener documento.
alter table personas drop constraint if exists personas_documento_tipo_check;
alter table personas add constraint personas_documento_tipo_check
  check (documento_tipo in ('rut', 'pasaporte', 'dni', 'otro', 'ninguno'));

/** Minúsculas y sin tildes, para buscar "jose" y encontrar "José". */
create or replace function sin_tildes(t text) returns text
language sql immutable as $$
  select lower(translate(coalesce(t, ''), 'áéíóúüñÁÉÍÓÚÜÑàèìòùÀÈÌÒÙ', 'aeiouunAEIOUUNaeiouAEIOU'))
$$;

/** Lo que recepción ve de una persona. Agrega si tiene cuenta, tarjeta y de dónde viene. */
create or replace function persona_vista(p personas) returns json
language sql stable as $$
  select json_build_object(
    'persona_id', p.id, 'nombre', p.nombre,
    'rut_mascara', coalesce(p.rut_mascara, p.documento_mascara),
    'documento_tipo', p.documento_tipo, 'documento_pais', p.documento_pais,
    'documento_mascara', coalesce(p.rut_mascara, p.documento_mascara),
    'tono', p.tono, 'segmento', p.segmento, 'verificada', p.verificada,
    'origen', p.origen,
    'con_cuenta', p.user_id is not null,
    'con_tarjeta', exists (select 1 from credenciales c where c.persona_id = p.id and c.tipo = 'nfc_tarjeta' and c.estado = 'activa')
  )
$$;

/** Busca por nombre: cada palabra escrita tiene que aparecer, sin importar tildes. Hasta 8. */
create or replace function buscar_por_nombre(p_texto text) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  palabras text[] := array_remove(string_to_array(sin_tildes(trim(coalesce(p_texto, ''))), ' '), '');
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  if length(array_to_string(palabras, '')) < 3 then perform falla('busqueda_corta'); end if;
  return coalesce((
    select json_agg(persona_vista(p) order by p.nombre)
    from (
      select * from personas x
      where not exists (select 1 from unnest(palabras) w where position(w in sin_tildes(x.nombre)) = 0)
      order by x.nombre
      limit 8
    ) p
  ), '[]'::json);
end $$;
grant execute on function buscar_por_nombre(text) to authenticated;

/**
 * Recepción registra a una persona sin cuenta. Con documento: si ya existe alguien con ese
 * documento, no se duplica y se devuelve esa persona ('existia': true). Sin documento, el
 * guardia debe haber buscado antes por nombre. El consentimiento lo confirma el guardia.
 */
create or replace function crear_persona_recepcion(
  p_nombre text,
  p_doc_tipo text,
  p_doc_pais text,
  p_doc_numero text,
  p_telefono text,
  p_segmento text,
  p_consentimiento boolean
) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  tipo text := lower(coalesce(nullif(trim(p_doc_tipo), ''), 'ninguno'));
  pais text := upper(trim(coalesce(p_doc_pais, '')));
  tel text := nullif(trim(coalesce(p_telefono, '')), '');
  seg text := coalesce(nullif(trim(p_segmento), ''), 'Vecino/a');
  numero text;
  huella text;
  existente personas;
  quien uuid;
  pid uuid;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  quien := quien_registra();
  if coalesce(trim(p_nombre), '') = '' then perform falla('nombre_vacio'); end if;
  if not coalesce(p_consentimiento, false) then perform falla('sin_consentimiento'); end if;
  if tel is not null and tel !~ '^\+[1-9][0-9]{7,14}$' then perform falla('telefono_invalido'); end if;
  if seg not in ('Emprendimiento', 'Startup', 'Estudiante', 'Vecino/a', 'Empresa', 'Búsqueda de empleo') then perform falla('segmento_invalido'); end if;
  if tipo not in ('rut', 'pasaporte', 'dni', 'otro', 'ninguno') then perform falla('documento_invalido'); end if;
  if tipo <> 'ninguno' and coalesce(trim(p_doc_numero), '') = '' then perform falla('documento_invalido'); end if;

  if tipo = 'rut' then
    numero := rut_normalizado(p_doc_numero);
    if numero is null then perform falla('rut_invalido'); end if;
    huella := encode(hmac(numero, clave_rut(), 'sha256'), 'hex');
    select * into existente from personas where rut_huella = huella;
  elsif tipo <> 'ninguno' then
    if pais !~ '^[A-Z]{2}$' then perform falla('pais_invalido'); end if;
    numero := documento_normalizado(p_doc_numero);
    if numero is null then perform falla('documento_invalido'); end if;
    huella := documento_huella(tipo, numero);
    select * into existente from personas where documento_huella = huella;
  end if;
  if existente.id is not null then
    return json_build_object('persona', persona_vista(existente), 'existia', true);
  end if;

  insert into personas (nombre, telefono, segmento, origen, registrado_por, consentimiento_at, verificada, documento_tipo, documento_pais)
  values (trim(p_nombre), tel, seg, 'recepcion', quien, now(), true, tipo, case when tipo = 'rut' then 'CL' when tipo = 'ninguno' then null else pais end)
  returning id into pid;
  if tipo = 'rut' then
    update personas set rut_cifrado = pgp_sym_encrypt(numero, clave_rut()), rut_huella = huella, rut_mascara = rut_mascara(numero) where id = pid;
  elsif tipo <> 'ninguno' then
    update personas set documento_cifrado = pgp_sym_encrypt(numero, clave_rut()), documento_huella = huella, documento_mascara = documento_mascara(numero) where id = pid;
  end if;
  return json_build_object('persona', (select persona_vista(p) from personas p where p.id = pid), 'existia', false);
end $$;
grant execute on function crear_persona_recepcion(text, text, text, text, text, text, boolean) to authenticated;

/**
 * Une un perfil creado en recepción con la cuenta que la persona creó después en la app
 * (paso 1 del registro). El guardia verifica el documento en persona antes de hacerlo.
 */
create or replace function vincular_cuenta(p_persona uuid, p_correo text) returns json
language plpgsql security definer set search_path = public as $$
declare
  per personas;
  cuenta uuid;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  select * into per from personas where id = p_persona;
  if per.id is null then perform falla('persona_inexistente'); end if;
  if per.user_id is not null then perform falla('persona_con_cuenta'); end if;
  select id into cuenta from auth.users where lower(email) = lower(trim(coalesce(p_correo, '')));
  if cuenta is null then perform falla('cuenta_inexistente'); end if;
  if exists (select 1 from personas where user_id = cuenta) then perform falla('cuenta_con_perfil'); end if;
  update personas set user_id = cuenta where id = per.id returning * into per;
  return persona_vista(per);
end $$;
grant execute on function vincular_cuenta(uuid, text) to authenticated;

/** Recepción también asigna tarjetas (antes solo administración o el servidor). */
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
    update credenciales set estado = 'activa', baja_at = null where id = c.id;
    return c.id;
  end if;
  insert into credenciales (persona_id, tipo, huella_uid, dispositivo)
  values (p_persona, 'nfc_tarjeta', h, 'Tarjeta por UID')
  returning id into c.id;
  return c.id;
end $$;

/**
 * Quita las tarjetas de una persona para poder entregarlas a otra. La credencial queda dada
 * de baja (el historial de accesos la conserva) y se borra la huella del UID: la tarjeta
 * vuelve a leerse como "sin asignar". Devuelve cuántas tarjetas se quitaron.
 */
create or replace function quitar_tarjetas(p_persona uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  if not (es_servicio() or es_staff()) then perform falla('sin_permiso'); end if;
  update credenciales set estado = 'revocada', baja_at = now(), huella_uid = null
  where persona_id = p_persona and tipo = 'nfc_tarjeta' and estado = 'activa';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function quitar_tarjetas(uuid) to authenticated;

/** Pasa una tarjeta que era de otra persona a p_persona, en un solo paso. */
create or replace function reasignar_tarjeta(p_persona uuid, p_uid text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not (es_servicio() or es_staff()) then perform falla('sin_permiso'); end if;
  if uid_normalizado(p_uid) is null then perform falla('uid_invalido'); end if;
  update credenciales set estado = 'revocada', baja_at = now(), huella_uid = null
  where huella_uid = huella_uid(p_uid) and persona_id <> p_persona;
  return enrolar_tarjeta(p_persona, p_uid);
end $$;
grant execute on function reasignar_tarjeta(uuid, text) to authenticated;

/**
 * Igual que en 0013, con un cambio: si el documento es de un perfil creado en recepción (sin
 * cuenta), no se vincula solo. Cualquiera que conozca un número ajeno podría quedarse con ese
 * perfil y su tarjeta; la persona se acerca al mesón y el guardia lo vincula (vincular_cuenta).
 */
create or replace function guardar_persona(
  p_nombre text,
  p_doc_tipo text,
  p_doc_pais text,
  p_doc_numero text,
  p_telefono text,
  p_segmento text,
  p_ocupacion text,
  p_motivo text
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  actual personas;
  otra personas;
  tipo text := lower(coalesce(p_doc_tipo, ''));
  pais text := upper(trim(coalesce(p_doc_pais, '')));
  cambia_doc boolean := coalesce(trim(p_doc_numero), '') <> '';
  numero text;
  huella text;
  pid uuid;
begin
  if auth.uid() is null then perform falla('sin_sesion'); end if;
  if coalesce(trim(p_nombre), '') = '' then perform falla('nombre_vacio'); end if;
  if tipo not in ('rut', 'pasaporte', 'dni', 'otro') then perform falla('documento_invalido'); end if;
  if coalesce(p_telefono, '') !~ '^\+[1-9][0-9]{7,14}$' then perform falla('telefono_invalido'); end if;

  select * into actual from personas where user_id = auth.uid();
  if not cambia_doc and (actual.id is null or actual.documento_tipo <> tipo) then perform falla('documento_invalido'); end if;

  if cambia_doc and tipo = 'rut' then
    numero := rut_normalizado(p_doc_numero);
    if numero is null then perform falla('rut_invalido'); end if;
    huella := encode(hmac(numero, clave_rut(), 'sha256'), 'hex');
    select * into otra from personas where rut_huella = huella and id is distinct from actual.id;
  elsif cambia_doc then
    if pais !~ '^[A-Z]{2}$' then perform falla('pais_invalido'); end if;
    numero := documento_normalizado(p_doc_numero);
    if numero is null then perform falla('documento_invalido'); end if;
    huella := documento_huella(tipo, numero);
    select * into otra from personas where documento_huella = huella and id is distinct from actual.id;
  end if;
  if otra.id is not null and otra.user_id is null then perform falla('perfil_en_recepcion'); end if;
  if otra.id is not null then perform falla(case when tipo = 'rut' then 'rut_registrado' else 'documento_registrado' end); end if;

  if actual.id is null then
    insert into personas (user_id, nombre, telefono, segmento, ocupacion, motivo, consentimiento_at)
    values (auth.uid(), trim(p_nombre), p_telefono, p_segmento, coalesce(p_ocupacion, ''), coalesce(p_motivo, ''), now())
    returning id into pid;
  else
    update personas set
      nombre = trim(p_nombre), telefono = p_telefono, segmento = p_segmento,
      ocupacion = coalesce(p_ocupacion, ''), motivo = coalesce(p_motivo, '')
    where id = actual.id;
    pid := actual.id;
  end if;

  if cambia_doc and tipo = 'rut' then
    update personas set
      documento_tipo = 'rut', documento_pais = 'CL',
      rut_cifrado = pgp_sym_encrypt(numero, clave_rut()), rut_huella = huella, rut_mascara = rut_mascara(numero),
      documento_cifrado = null, documento_huella = null, documento_mascara = null
    where id = pid;
  elsif cambia_doc then
    update personas set
      documento_tipo = tipo, documento_pais = pais,
      documento_cifrado = pgp_sym_encrypt(numero, clave_rut()), documento_huella = huella, documento_mascara = documento_mascara(numero),
      rut_cifrado = null, rut_huella = null, rut_mascara = null
    where id = pid;
  end if;
  return pid;
end $$;
