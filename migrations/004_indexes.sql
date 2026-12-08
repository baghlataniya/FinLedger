CREATE INDEX IF NOT EXISTS jobs_due_idx ON payment_jobs(next_attempt) WHERE status IN ('pending','reconcile');
CREATE INDEX IF NOT EXISTS jobs_owner_idx ON payment_jobs(owner,next_attempt DESC);
CREATE INDEX IF NOT EXISTS events_unpublished_idx ON payment_events(id) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS events_job_idx ON payment_events(job_id);
