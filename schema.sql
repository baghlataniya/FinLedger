CREATE TABLE wallets(id text PRIMARY KEY, balance bigint NOT NULL CHECK(balance >= 0));
CREATE TABLE transfers(id uuid PRIMARY KEY, idem_key text UNIQUE NOT NULL, sender text NOT NULL REFERENCES wallets, recipient text NOT NULL REFERENCES wallets, amount bigint NOT NULL CHECK(amount > 0), CHECK(sender <> recipient), created_at timestamptz DEFAULT now());
CREATE TABLE ledger(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, transfer_id uuid NOT NULL REFERENCES transfers, wallet_id text NOT NULL REFERENCES wallets, delta bigint NOT NULL CHECK(delta <> 0), UNIQUE(transfer_id,wallet_id));
INSERT INTO wallets VALUES ('alice',100000),('bob',0);
