-- Reviewer/admin dashboards display owner email addresses for shared assessments.
-- Resolve the owner independently of audit actors, including migrated versions.
-- Do not grant register_api or browser roles direct access to auth.users.
create function register.portfolio_owner_email(w uuid, owner_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select u.email::text from auth.users u
  where u.id=owner_id
    and register.review_role(w) in ('reviewer','admin')
    and exists (
      select 1 from register.assessment_versions v
      join register.version_reviews r on r.version_id=v.id
      where r.workspace_id=w and v.user_id=u.id
    )
$$;
revoke all on function register.portfolio_owner_email(uuid,uuid) from public,anon,authenticated;
grant execute on function register.portfolio_owner_email(uuid,uuid) to register_api;
