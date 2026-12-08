import {randomUUID} from 'node:crypto';

export async function transferFunds(pool, {sender,recipient,amount}, key) {
 const db=await pool.connect();
 try {
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
  const prior=(await db.query('SELECT * FROM transfers WHERE idem_key=$1',[key])).rows[0];
  if(prior){await db.query('COMMIT');if(prior.sender!==sender||prior.recipient!==recipient||BigInt(prior.amount)!==BigInt(amount))return {status:409,body:{error:'Key reused with different payload'}};return {status:200,body:prior};}
  const wallets=(await db.query('SELECT * FROM wallets WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE',[[sender,recipient]])).rows;
  if(wallets.length!==2){await db.query('ROLLBACK');return {status:404,body:{error:'Wallet not found'}};}
  if(BigInt(wallets.find(w=>w.id===sender).balance)<BigInt(amount)){await db.query('ROLLBACK');return {status:409,body:{error:'Insufficient funds'}};}
  const id=randomUUID();
  const transfer=(await db.query('INSERT INTO transfers(id,idem_key,sender,recipient,amount) VALUES($1,$2,$3,$4,$5) RETURNING *',[id,key,sender,recipient,amount])).rows[0];
  await db.query('UPDATE wallets SET balance=balance-$1 WHERE id=$2',[amount,sender]);
  await db.query('UPDATE wallets SET balance=balance+$1 WHERE id=$2',[amount,recipient]);
  await db.query('INSERT INTO ledger(transfer_id,wallet_id,delta) VALUES($1,$2,$3),($1,$4,$5)',[id,sender,-amount,recipient,amount]);
  await db.query('COMMIT');return {status:201,body:transfer};
 } catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;} finally{db.release();}
}
