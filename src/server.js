import {startPublisher} from './distributed.js';
import {startWorker} from './operations.js';
import pg from 'pg';
import {createApp} from './app.js';
const pool = new pg.Pool({connectionString:process.env.DATABASE_URL});
if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32) throw Error('Set JWT_SECRET (32+ characters) in .env');
let stopWorker=()=>{};
let stopPublisher=()=>{};

const server = createApp(pool).listen(
    Number(process.env.PORT||3000),
    '0.0.0.0',
    ()=>{
        stopWorker=startWorker(pool);
        stopPublisher=startPublisher(pool);
        console.log('FinLedger listening locally');
    }
);

server.on('error',async(err)=>{
    console.error('Server startup failed:',err.message);
    await pool.end();
    process.exit(1);
});
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{stopWorker();stopPublisher();server.close(async()=>{await pool.end();});});
