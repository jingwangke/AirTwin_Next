-- Hide conversations persistently while retaining computation provenance and audit events.
ALTER TABLE at_agent_run ADD COLUMN deleted_at DATETIME(3) NULL;
