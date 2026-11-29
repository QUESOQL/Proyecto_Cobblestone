-- AforoON · perfil internacional (etapa 1 de las mejoras de registro).
-- Cualquier persona puede registrarse, tenga o no RUT: elige el tipo de documento (RUT,
-- pasaporte, DNI u otro) y su país. El teléfono se guarda en formato E.164 (+56912345678).
--
-- El RUT sigue en sus columnas de siempre (rut_cifrado, rut_huella, rut_mascara), así que la
-- búsqueda por RUT, la demo y las pruebas no cambian. Los otros documentos van en columnas
-- documento_* con el mismo cuidado: cifrado, huella HMAC para buscar sin descifrar y máscara
-- para mostrar. La clave es la misma de clave_rut() (Vault).

alter table personas
  add column if not exists documento_tipo text not null default 'rut'
    check (documento_tipo in ('rut', 'pasaporte', 'dni', 'otro')),
  add column if not exists documento_pais text check (documento_pais ~ '^[A-Z]{2}$'),
  add column if not exists documento_cifrado bytea,
  add column if not exists documento_huella text unique,
  add column if not exists documento_mascara text;

-- Una persona con pasaporte no tiene máscara de RUT.
alter table personas alter column rut_mascara drop not null;

update personas set documento_pais = 'CL' where documento_tipo = 'rut' and documento_pais is null;

-- Teléfonos ya guardados como "+56 9 1234 5678" pasan a "+56912345678".
update personas set telefono = regexp_replace(telefono, '[^0-9+]', '', 'g')
where telefono is not null and regexp_replace(telefono, '[^0-9+]', '', 'g') ~ '^\+[1-9][0-9]{7,14}$';

-- La app puede leer el tipo, el país y la máscara; nunca el documento cifrado ni su huella.
grant select (documento_tipo, documento_pais, documento_mascara) on personas to authenticated;

/** "AB 123-456" → "AB123456". Nulo si no tiene entre 5 y 20 letras o números. */
create or replace function documento_normalizado(numero text) returns text
language sql immutable as $$
  select case when n ~ '^[A-Z0-9]{5,20}$' then n end
  from (select upper(regexp_replace(coalesce(numero, ''), '[^0-9A-Za-z]', '', 'g')) as n) x
$$;

/** "AB123456" → "***456": lo único que ve recepción. */
create or replace function documento_mascara(normalizado text) returns text
language sql immutable as $$ select '***' || right(normalizado, 3) $$;

/**
 * Huella para buscar un documento que no es RUT. No incluye el país: el guardia puede buscar
 * un pasaporte sin saber quién lo emitió.
 */
create or replace function documento_huella(tipo text, normalizado text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select encode(hmac('doc:' || tipo || ':' || normalizado, clave_rut(), 'sha256'), 'hex')
$$;
revoke all on function documento_huella(text, text) from public, anon, authenticated;

/**
 * Crea o actualiza el perfil de quien llama. Reemplaza a registrar_persona (que queda solo por
 * compatibilidad). Al editar, un número de documento vacío deja el documento como estaba,
 * porque la app nunca conoce el número completo.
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
  -- Sin número: solo vale al editar, y sin cambiar el tipo de documento.
  if not cambia_doc and (actual.id is null or actual.documento_tipo <> tipo) then perform falla('documento_invalido'); end if;

  if cambia_doc and tipo = 'rut' then
    numero := rut_normalizado(p_doc_numero);
    if numero is null then perform falla('rut_invalido'); end if;
    huella := encode(hmac(numero, clave_rut(), 'sha256'), 'hex');
    if exists (select 1 from personas where rut_huella = huella and id is distinct from actual.id) then perform falla('rut_registrado'); end if;
  elsif cambia_doc then
    if pais !~ '^[A-Z]{2}$' then perform falla('pais_invalido'); end if;
    numero := documento_normalizado(p_doc_numero);
    if numero is null then perform falla('documento_invalido'); end if;
    huella := documento_huella(tipo, numero);
    if exists (select 1 from personas where documento_huella = huella and id is distinct from actual.id) then perform falla('documento_registrado'); end if;
  end if;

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
grant execute on function guardar_persona(text, text, text, text, text, text, text, text) to authenticated;

/** Datos que recepción puede ver de una persona: nunca el documento completo. */
create or replace function persona_vista(p personas) returns json
language sql stable as $$
  select json_build_object(
    'persona_id', p.id, 'nombre', p.nombre,
    'rut_mascara', coalesce(p.rut_mascara, p.documento_mascara),
    'documento_tipo', p.documento_tipo, 'documento_pais', p.documento_pais,
    'documento_mascara', coalesce(p.rut_mascara, p.documento_mascara),
    'tono', p.tono, 'segmento', p.segmento, 'verificada', p.verificada
  )
$$;

/** Busca por cualquier documento comparando su huella: no se descifra ni se devuelve. */
create or replace function buscar_por_documento(p_tipo text, p_numero text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  tipo text := lower(coalesce(p_tipo, ''));
  numero text;
  per personas;
begin
  if not es_staff() then perform falla('sin_permiso'); end if;
  if tipo = 'rut' then return buscar_por_rut(p_numero); end if;
  if tipo not in ('pasaporte', 'dni', 'otro') then perform falla('documento_invalido'); end if;
  numero := documento_normalizado(p_numero);
  if numero is null then perform falla('documento_invalido'); end if;
  select * into per from personas where documento_huella = documento_huella(tipo, numero);
  if per.id is null then return null; end if;
  return persona_vista(per);
end $$;
grant execute on function buscar_por_documento(text, text) to authenticated;
