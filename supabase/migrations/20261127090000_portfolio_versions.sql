-- Owners resolve from auth.users rather than audit actors: versions saved before the review workflow have none.
-- Over max_rows the caller shows no totals, since counts from a partial history would mislead.
create function register.portfolio_versions(w uuid, max_rows integer) returns table(
  id uuid, assessment_id uuid, owner_id uuid, owner_email text, version integer, status text, score smallint,
  risk_level text, created_at timestamptz, purpose text, data_types jsonb, rules_version text, factors jsonb
) language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
  if coalesce(register.review_role(w), '') not in ('reviewer','admin') then
    raise exception 'Not permitted' using errcode='42501';
  end if;
  return query
  select v.id, v.assessment_id, v.user_id, u.email::text, v.version, v.status, v.score, v.risk_level, v.created_at,
         v.answers->>'purpose', v.answers->'dataTypes', v.rules_version, v.factors
  from register.version_reviews r
  join register.assessment_versions v on v.id=r.version_id
  left join auth.users u on u.id=v.user_id
  where r.workspace_id=w
  order by v.assessment_id, v.version
  limit max_rows;
end;
$$;
revoke all on function register.portfolio_versions(uuid,integer) from public,anon,authenticated;
grant execute on function register.portfolio_versions(uuid,integer) to register_api;
