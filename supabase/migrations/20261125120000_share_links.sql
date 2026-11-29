-- Read-only share links (SCRUM-36). The URL is a bearer credential, so only its SHA-256
-- digest is stored, and the expiry cap lives here so an API bug cannot mint a permanent link.

create table register.share_links (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique check (length(token_hash) = 32),
  version_id uuid not null references register.assessment_versions(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint share_links_expiry_window
    check (expires_at > created_at and expires_at <= created_at + interval '90 days')
);
create index share_links_version_idx on register.share_links(version_id, created_at desc);

-- No policy and no table grants: the API role reaches this table only through the
-- definer functions below, each of which checks ownership itself. A direct UPDATE could
-- otherwise clear revoked_at and re-arm a withdrawn link.
alter table register.share_links enable row level security;
alter table register.share_links force row level security;

create function register.create_share_link(v_id uuid, t_hash bytea, valid_days integer)
returns table(id uuid, created_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
  if register.current_user_id() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;
  select v.user_id into owner from register.assessment_versions v where v.id = v_id;
  -- One answer for missing and not-yours, so ids cannot be probed.
  if owner is null or owner <> register.current_user_id() then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  if valid_days is null or valid_days < 1 or valid_days > 90 then
    raise exception 'Expiry must be between 1 and 90 days' using errcode='22023';
  end if;
  return query
    insert into register.share_links(token_hash, version_id, expires_at)
    values (t_hash, v_id, now() + make_interval(days => valid_days))
    returning share_links.id, share_links.created_at, share_links.expires_at;
end;
$$;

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

-- No digest: nothing in the owner's list can be turned back into a working link.
create function register.share_links_for(v_id uuid)
returns table(id uuid, created_at timestamptz, expires_at timestamptz, revoked_at timestamptz, active boolean)
language sql stable security definer set search_path='' as $$
  select s.id, s.created_at, s.expires_at, s.revoked_at, (s.revoked_at is null and s.expires_at > now())
  from register.share_links s
  join register.assessment_versions v on v.id = s.version_id
  where s.version_id = v_id and v.user_id = register.current_user_id()
  order by s.created_at desc
$$;

-- Anonymous read. Returns no owner or reviewer identity, and enforces expiry and
-- revocation itself rather than trusting the caller.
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
