-- Bound the snapshot before resolving emails or loading factor arrays. The extra row detects overflow.
with visible as materialized (
  select v.id
  from register.assessment_versions v
  join register.version_reviews r on r.version_id=v.id
  where r.workspace_id=%(workspace_id)s
    and register.review_role(%(workspace_id)s) in ('reviewer','admin')
  order by v.assessment_id, v.version
  limit %(max_rows)s
)
select v.id, v.assessment_id, v.user_id as owner_id, o.email as owner_email,
       v.version, v.status, v.score, v.risk_level, v.created_at,
       v.answers->>'purpose' as purpose, v.answers->'dataTypes' as data_types,
       v.rules_version, v.mapping_version, coalesce(v.result->'factors', '[]'::jsonb) as factors
from visible join register.assessment_versions v on v.id=visible.id
left join register.portfolio_owner_emails(%(workspace_id)s) o on o.owner_id=v.user_id
order by v.assessment_id, v.version;
