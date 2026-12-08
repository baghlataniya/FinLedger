import {authenticate} from './security.js';
export function adminOnly(pool){return async(req,res,next)=>{const r=await pool.query('SELECT role FROM accounts WHERE id=$1',[req.user]);if(r.rows[0]?.role!=='admin')return res.status(403).json({error:'Administrator required'});next();};}
export function reviewStatus(decision){return decision==='approve'?'pending':decision==='reject'?'rejected':null;}
export function adminRoutes(app,pool,providers){
 app.get('/api/operations/me',authenticate,async(req,res)=>{const r=await pool.query('SELECT id,role FROM accounts WHERE id=$1',[req.user]);res.status(r.rowCount?200:401).json(r.rows[0]||{error:'Account missing'});});
 app.use('/api/admin',authenticate,adminOnly(pool));
 app.get('/api/admin/reviews',async(req,res)=>res.json((await pool.query("SELECT * FROM payment_jobs WHERE status='review' ORDER BY next_attempt LIMIT 100")).rows));
 app.get('/api/admin/audit',async(req,res)=>res.json((await pool.query('SELECT * FROM review_audit ORDER BY id DESC LIMIT 100')).rows));
 app.post('/api/admin/review',async(req,res)=>{const {id,decision,reason}=req.body||{},status=reviewStatus(decision);if(!status||typeof id!=='string'||typeof reason!=='string'||!reason.trim()||reason.length>500)return res.status(400).json({error:'Valid decision and reason required'});const db=await pool.connect();try{await db.query('BEGIN');const r=await db.query("UPDATE payment_jobs SET status=$2,next_attempt=now() WHERE id::text=$1 AND status='review' AND owner<>$3 RETURNING *",[id,status,req.user]);if(!r.rowCount){await db.query('ROLLBACK');return res.status(409).json({error:'Not awaiting review or own payment'});}await db.query('INSERT INTO review_audit(job_id,actor,decision,reason) VALUES($1,$2,$3,$4)',[id,req.user,decision,reason.trim()]);await db.query('INSERT INTO payment_events(job_id,kind) VALUES($1,$2)',[id,status]);await db.query('COMMIT');res.json(r.rows[0]);}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}});
 app.get('/api/admin/providers',(req,res)=>res.json(providers));
 app.post('/api/admin/providers', (req,res)=>{const p=providers.find(p=>p.name===req.body?.name);if(!p||typeof req.body.fail!=='boolean')return res.status(400).json({error:'Invalid provider or failure flag'});p.simulatedFailure=req.body.fail;if(!p.simulatedFailure){p.failures=0;p.openUntil=0;}res.json(p);});
}
