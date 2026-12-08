-- Serialize ledger changes per transfer and enforce exact debit/credit at commit.
CREATE FUNCTION check_transfer_ledger(tid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE t transfers%ROWTYPE;
BEGIN
 SELECT * INTO t FROM transfers WHERE id=tid FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF (SELECT count(*) FROM ledger WHERE transfer_id=tid) <> 2
 OR NOT EXISTS (SELECT 1 FROM ledger WHERE transfer_id=tid AND wallet_id=t.sender AND delta=-t.amount)
 OR NOT EXISTS (SELECT 1 FROM ledger WHERE transfer_id=tid AND wallet_id=t.recipient AND delta=t.amount) THEN
 RAISE EXCEPTION 'Invalid ledger for transfer %',tid USING ERRCODE='23514';
 END IF;
END $$;
CREATE FUNCTION enforce_transfer_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='transfers' THEN
   PERFORM check_transfer_ledger(NEW.id);
 ELSE
   IF TG_OP <> 'INSERT' THEN PERFORM check_transfer_ledger(OLD.transfer_id); END IF;
   IF TG_OP <> 'DELETE' THEN PERFORM check_transfer_ledger(NEW.transfer_id); END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transfer_ledger_check AFTER INSERT OR UPDATE ON transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_transfer_ledger();
CREATE CONSTRAINT TRIGGER ledger_transfer_check AFTER INSERT OR UPDATE OR DELETE ON ledger DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_transfer_ledger();
-- Validate existing data too; abort migration if inconsistent.
SELECT check_transfer_ledger(id) FROM transfers;
