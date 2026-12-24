-- Simple agent workflow: a command carries the agent's plain-English
-- description of what it does, and requests reach people through the bell
-- (in-app notifications) plus email/push, on by default, off in settings.
ALTER TABLE agent_task_requests ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE agent_task_approvals ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_notifications boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_notifications boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('secret_request','task_approval','agent_request')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  environment_id uuid REFERENCES environments(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES agents(id) ON DELETE CASCADE,
  request_id uuid,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_recent
  ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_unread
  ON notifications(user_id) WHERE read_at IS NULL;
