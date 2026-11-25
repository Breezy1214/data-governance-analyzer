-- Read-only share links for legal or partner review (SCRUM-36).
--
-- A share link is a bearer credential: whoever holds the URL can read the assessment
-- without signing in. Three things follow from that, and they shape this whole file.
--
-- 1. The token is never stored. Only its SHA-256 digest is, so a disclosure of this
--    table cannot be turned into working links. The token exists in the creating
--    response and nowhere else; it cannot be shown again.
-- 2. A link always expires. There is no unbounded option, and the upper bound is
--    enforced here rather than in the API, so a bug upstream cannot mint a permanent one.
-- 3. The shared view carries no account details. The reader gets the assessment, not
--    the owner: no user id, no email, no reviewer identity.

create table register.share_links (
  id uuid primary key default gen_random_uuid(),
  -- 32 raw bytes of SHA-256. The token itself never reaches the database.
  token_hash bytea not null unique check (length(token_hash) = 32),
  version_id uuid not null references register.assessment_versions(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint share_links_expiry_window
    check (expires_at > created_at and expires_at <= created_at + interval '90 days')
);
create index share_links_version_idx on register.share_links(version_id, created_at desc);

alter table register.share_links enable row level security;
alter table register.share_links force row level security;

-- Only the owner of the assessment may see or manage its links. Reading a shared
-- assessment does not go through this table's policies; it goes through the definer
-- function below, which never exposes a row.
create policy share_links_owner on register.share_links
  for all to register_api
  using (exists (
    select 1 from register.assessment_versions v
    where v.id = version_id and v.user_id = register.current_user_id()
  ))
  with check (exists (
    select 1 from register.assessment_versions v
    where v.id = version_id and v.user_id = register.current_user_id()
  ));

-- Mint a link for a version the caller owns. Returns the row id; the caller already
-- holds the token and is the only party that ever will.
create function register.create_share_link(v_id uuid, t_hash bytea, valid_days integer)
returns table(id uuid, expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
  if register.current_user_id() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;
  select v.user_id into owner from register.assessment_versions v where v.id = v_id;
  -- Same message whether the version is missing or belongs to someone else, so a link
  -- cannot be used to probe which assessment ids exist.
  if owner is null or owner <> register.current_user_id() then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  if valid_days is null or valid_days < 1 or valid_days > 90 then
    raise exception 'Expiry must be between 1 and 90 days' using errcode='22023';
  end if;
  return query
    insert into register.share_links(token_hash, version_id, created_by, expires_at)
    values (t_hash, v_id, register.current_user_id(), now() + make_interval(days => valid_days))
    returning share_links.id, share_links.expires_at;
end;
$$;

-- Revoking is immediate and permanent; a revoked link is never re-armed.
create function register.revoke_share_link(link_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
  if register.current_user_id() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;
  update register.share_links s set revoked_at = now()
  where s.id = link_id and s.revoked_at is null
    and exists (
      select 1 from register.assessment_versions v
      where v.id = s.version_id and v.user_id = register.current_user_id()
    );
  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

-- The owner's own list. Deliberately returns no token or digest: there is nothing here
-- that could be turned back into a working link.
create function register.share_links_for(v_id uuid)
returns table(id uuid, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz)
language sql stable security definer set search_path='' as $$
  select s.id, s.created_at, s.expires_at, s.revoked_at
  from register.share_links s
  join register.assessment_versions v on v.id = s.version_id
  where s.version_id = v_id and v.user_id = register.current_user_id()
  order by s.created_at desc
$$;

-- What an anonymous holder of a link may read.
--
-- No user_id, no email, no reviewer identity, and no answers key that could carry a
-- description. Expiry and revocation are checked here rather than by the caller, so a
-- stale link cannot be read even if an upstream check is forgotten.
create function register.read_shared_assessment(t_hash bytea)
returns table(
  assessment_id uuid, version integer, status text, answers jsonb, result jsonb,
  score smallint, risk_level text, created_at timestamptz,
  rules_version text, mapping_version text, expires_at timestamptz
)
language sql stable security definer set search_path='' as $$
  select v.assessment_id, v.version, v.status, v.answers, v.result, v.score, v.risk_level,
         v.created_at, v.rules_version, v.mapping_version, s.expires_at
  from register.share_links s
  join register.assessment_versions v on v.id = s.version_id
  where s.token_hash = t_hash and s.revoked_at is null and s.expires_at > now()
$$;

revoke all on function register.create_share_link(uuid,bytea,integer),
  register.revoke_share_link(uuid), register.share_links_for(uuid),
  register.read_shared_assessment(bytea) from public, anon, authenticated;
grant execute on function register.create_share_link(uuid,bytea,integer),
  register.revoke_share_link(uuid), register.share_links_for(uuid),
  register.read_shared_assessment(bytea) to register_api;
grant select, insert, update on register.share_links to register_api;
