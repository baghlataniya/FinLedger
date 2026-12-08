import {adminRoutes} from './admin.js';
import {randomUUID} from 'node:crypto';
import {hashPassword,verifyPassword,token,authenticate} from './security.js';
import {validTransfer} from './validate.js';
import {transferFunds} from './services/transfers.js';
const providers=[{name:'sandbox-primary',latency:30,failures:0,openUntil:0},{name:'sandbox-secondary',latency:80,failures:0,openUntil:0}];
export function risk(amount){return amount>500000?100:amount>50000?50:0;}
export function chooseProvider(list,now=Date.now()){return list.filter(p=>p.openUntil<=now).sort((a,b)=>(a.latency+a.failures*100)-(b.latency+b.failures*100))[0];}
export function operations(app,pool){
 adminRoutes(app,pool,providers);
 app.post('/api/auth/register',async(req,res)=>{const {username,password}=req.body||{};if(typeof username!=='string'||!/^user_[a-z0-9_]{3,32}$/.test(username)||typeof password!=='string'||password.length<10||password.length>128)return res.status(400).json({error:'Use user_ followed by 3–32 lowercase letters/digits/underscores; password 10–128 characters'});const db=await pool.connect();try{await db.query('BEGIN');await db.query('INSERT INTO wallets VALUES($1,0)',[username]);await db.query('INSERT INTO accounts(id,password_hash) VALUES($1,$2)',[username,hashPassword(password)]);await db.query('COMMIT');res.status(201).json({token:token(username)});}catch(e){await db.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'Username exists'});throw e;}finally{db.release();}});
 app.post('/api/auth/login',async(req,res)=>{const {username,password}=req.body||{};if(typeof username!=='string'||typeof password!=='string'||password.length>128)return res.sendStatus(400);const a=(await pool.query('SELECT * FROM accounts WHERE id=$1',[username])).rows[0];if(!a||!verifyPassword(password,a.password_hash))return res.status(401).json({error:'Invalid credentials'});res.json({token:token(username)});});
 app.get('/api/operations/wallet',authenticate,async(req,res)=>res.json((await pool.query('SELECT * FROM wallets WHERE id=$1',[req.user])).rows[0]));
 app.post('/api/operations/fund',authenticate,async(req,res)=>{const key=req.get('Idempotency-Key');if(!key||key.length>100)return res.status(400).json({error:'Key required'});const r=await transferFunds(pool,{sender:'alice',recipient:req.user,amount:1000},'fund:'+req.user+':'+new Date().toISOString().slice(0,10));res.status(r.status).json(r.body);});
 app.get('/api/operations/summary',authenticate,async(req,res)=>{const jobs=(await pool.query('SELECT status,count(*)::int AS count FROM payment_jobs WHERE owner=$1 GROUP BY status',[req.user])).rows;const events=(await pool.query('SELECT count(*)::int AS total,count(e.published_at)::int AS published FROM payment_events e JOIN payment_jobs j ON j.id=e.job_id WHERE j.owner=$1',[req.user])).rows[0];res.json({jobs,events});});
 app.get('/api/operations/providers',authenticate,(req,res)=>res.json(providers));
 app.get('/api/operations/jobs',authenticate,async(req,res)=>res.json((await pool.query('SELECT * FROM payment_jobs WHERE owner=$1 ORDER BY next_attempt DESC LIMIT 100',[req.user])).rows));
 app.post('/api/operations/jobs',authenticate,async(req,res)=>{const key=req.get('Idempotency-Key'),body={...req.body,sender:req.user};if(!validTransfer(body,key))return res.status(400).json({error:'Invalid payment'});if(!(await pool.query('SELECT 1 FROM wallets WHERE id=$1',[body.recipient])).rowCount)return res.status(404).json({error:'Recipient wallet not found'});const db=await pool.connect();try{await db.query('BEGIN');const r=await db.query('INSERT INTO payment_jobs(id,owner,idem_key,recipient,amount,status) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(owner,idem_key) DO NOTHING RETURNING *',[randomUUID(),req.user,key,body.recipient,body.amount,risk(body.amount)===100?'review':'pending']);const job=r.rows[0]||(await db.query('SELECT * FROM payment_jobs WHERE owner=$1 AND idem_key=$2',[req.user,key])).rows[0];if(job.recipient!==body.recipient||BigInt(job.amount)!==BigInt(body.amount)){await db.query('ROLLBACK');return res.status(409).json({error:'Key reused'});}
if(r.rowCount){
    const sender = (await db.query(
        'SELECT balance FROM wallets WHERE id=$1',
        [req.user]
    )).rows[0];

    if(!sender || BigInt(sender.balance)<BigInt(body.amount)){
        await db.query('ROLLBACK');
        return res.status(409).json({error:'Insufficient funds'});
    }

    await db.query(
        'INSERT INTO payment_events(job_id,kind) VALUES($1,$2)',
        [job.id,job.status]
    );
}
await db.query('COMMIT');res.status(202).json(job);}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}});
 app.get('/api/operations/events',authenticate,async(req,res)=>res.json((await pool.query('SELECT e.* FROM payment_events e JOIN payment_jobs j ON j.id=e.job_id WHERE j.owner=$1 ORDER BY e.id DESC LIMIT 100',[req.user])).rows));
 app.post('/api/operations/reconcile',authenticate,async(req,res)=>{const r=await pool.query("UPDATE payment_jobs SET status='pending',next_attempt=now(),attempts=0 WHERE owner=$1 AND id::text=$2 AND status='reconcile' RETURNING *",[req.user,req.body?.id]);res.status(r.rowCount?200:404).json(r.rows[0]||{error:'No reconcilable job'});});
 app.get('/metrics' ,async(req,res)=>{const rows=(await pool.query('SELECT status,count(*) AS count FROM payment_jobs GROUP BY status')).rows;res.type('text/plain').send('# TYPE finledger_jobs gauge\n'+rows.map(r=>`finledger_jobs{status="${r.status}"} ${r.count}`).join('\n')+'\n');});
}
export function startWorker(pool){let busy=false;const timer=setInterval(async()=>{if(busy)return;busy=true;let db;try{db=await pool.connect();await db.query('BEGIN');const j=(await db.query("SELECT * FROM payment_jobs WHERE status IN ('pending','reconcile') AND next_attempt<=now() ORDER BY next_attempt FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];if(j){const prior=(await db.query('SELECT id FROM transfers WHERE idem_key=$1',['job:'+j.id])).rows[0];if(prior){await db.query("UPDATE payment_jobs SET status='completed',transfer_id=$2,error=NULL WHERE id=$1",[j.id,prior.id]);await db.query("INSERT INTO payment_events(job_id,kind) VALUES($1,'completed')",[j.id]);await db.query('COMMIT');return;}if(j.status==='reconcile'){await db.query("UPDATE payment_jobs SET next_attempt=now()+interval '60 seconds' WHERE id=$1",[j.id]);await db.query('COMMIT');return;}const p=chooseProvider(providers);if(p){let status='pending',error=null,transfer=null;try{if(p.simulatedFailure || process.env.SIMULATE_PRIMARY_FAILURE==='1'&&p.name==='sandbox-primary')throw Error('Simulated provider failure');const r=await transferFunds(pool,{sender:j.owner,recipient:j.recipient,amount:Number(j.amount)},'job:'+j.id);status=r.status<300?'completed':'failed';transfer=r.body.id||null;error=r.body.error||null;p.failures=0;}catch(e){error='Provider or processing failure';p.failures++;if(p.failures>=2)p.openUntil=Date.now()+30000;if(j.attempts>=4)status='reconcile';}await db.query("UPDATE payment_jobs SET status=$2,attempts=attempts+1,provider=$3,error=$4,transfer_id=$5,next_attempt=now()+($6*interval '1 second') WHERE id=$1",[j.id,status,p.name,error,transfer,2**Math.min(j.attempts,5)]);await db.query('INSERT INTO payment_events(job_id,kind) VALUES($1,$2)',[j.id,status]);}}await db.query('COMMIT');}catch(e){if(db)await db.query('ROLLBACK').catch(()=>{});console.error('worker',e.message);}finally{db?.release();busy=false;}},1000);return ()=>clearInterval(timer);}
