-- Reviewer/admin dashboards display owner email addresses for shared assessments.
-- Resolve owners independently of audit actors, including migrated versions, in one pass per workspace.
-- Do not grant register_api or browser roles direct access to auth.users.
create function register.portfolio_owner_emails(w uuid) returns table(owner_id uuid, email text)
language sql stable security definer set search_path='' as $$
  select u.id, u.email::text from auth.users u
  where register.review_role(w) in ('reviewer','admin')
    and u.id in (
      select v.user_id from register.assessment_versions v
      join register.version_reviews r on r.version_id=v.id
      where r.workspace_id=w
    )
$$;
revoke all on function register.portfolio_owner_emails(uuid) from public,anon,authenticated;
grant execute on function register.portfolio_owner_emails(uuid) to register_api;
