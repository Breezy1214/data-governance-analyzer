-- Only shared versions in the selected workspace. RLS still applies; no private drafts or other workspaces.
select v.id, v.assessment_id, v.user_id as owner_id,
       coalesce(n.actor_name, v.user_id::text) as owner_name,
       v.version, v.status, v.score, v.risk_level, v.created_at,
       v.answers->>'purpose' as purpose, v.answers->'dataTypes' as data_types,
       v.rules_version, v.mapping_version, coalesce(v.result->'factors', '[]'::jsonb) as factors
from register.assessment_versions v
join register.version_reviews r on r.version_id=v.id
left join lateral (
  select actor_name from register.review_actor_names(v.id) where actor_id=v.user_id
) n on true
where r.workspace_id=%(workspace_id)s
  and register.review_role(%(workspace_id)s) in ('reviewer','admin')
order by v.assessment_id, v.version;
