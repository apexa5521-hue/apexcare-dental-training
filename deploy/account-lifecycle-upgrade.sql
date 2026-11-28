-- Account removal keeps training history: a removed member is marked, not erased.
alter table qib.memberships add column if not exists deactivated_at timestamptz;
alter table qib.memberships add column if not exists deactivated_by uuid;
