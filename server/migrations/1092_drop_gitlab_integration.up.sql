-- Removes the custom GitLab OAuth/issue-sync/comment-relay integration
-- (migrations 551, 552, 553, 554, 555, 560): it never worked reliably in
-- practice and the self-hosted VCS integration (server/internal/integrations/vcs)
-- already covers the one piece actually used — PR mirroring and autoclose for
-- self-hosted GitLab alongside Forgejo/Gitea/GitHub. The original migrations
-- are left in place as a historical record; this one tears down what they built.
--
-- Drop order follows the FK dependency chain: issue_merge_request and
-- gitlab_issue reference gitlab_merge_request / gitlab_connection, so they go
-- first; gitlab_connection goes last.
DROP TABLE IF EXISTS issue_merge_request;
DROP TABLE IF EXISTS gitlab_merge_request;
DROP TABLE IF EXISTS gitlab_issue;
DROP TABLE IF EXISTS gitlab_user_link;
DROP TABLE IF EXISTS gitlab_connection;

-- The unique index on comment.gitlab_note_id drops automatically with the column.
ALTER TABLE comment DROP COLUMN IF EXISTS gitlab_note_id;

-- Identity-shell personas created for GitLab comment attribution (migration
-- 555 flipped them to kind='system') have no purpose once gitlab_note_id and
-- the connection tables are gone.
DELETE FROM agent WHERE kind = 'system' AND system_key LIKE 'gitlab:%';
