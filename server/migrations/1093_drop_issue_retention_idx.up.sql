-- Drops the partial index built by migration 563 for the issue-retention
-- sweeper, which is removed: it deleted any closed issue older than the
-- retention window regardless of origin, including plain Multica text
-- issues that were never part of the GitLab-sync clutter it was built for.
DROP INDEX CONCURRENTLY IF EXISTS idx_issue_closed_updated_at;
