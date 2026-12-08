import {performance} from 'node:perf_hooks';
const base=process.env.BASE_URL||'http://127.0.0.1:3000';
const n=Number(process.env.REQUESTS||200), concurrency=Number(process.env.CONCURRENCY||10);
if(!Number.isInteger(n)||n<1||!Number.isInteger(concurrency)||concurrency<1)throw Error('Positive integer settings required');
let next=0;const samples=[],statuses={};const start=performance.now();
await Promise.all(Array.from({length:Math.min(n,concurrency)},async()=>{while(next++<n){const t=performance.now();try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(10000)});await r.text();statuses[r.status]=(statuses[r.status]||0)+1;}catch{statuses.error=(statuses.error||0)+1;}samples.push(performance.now()-t);}}));
samples.sort((a,b)=>a-b);const seconds=(performance.now()-start)/1000;console.log(JSON.stringify({endpoint:'/health',requests:n,concurrency,statuses,requestsPerSecond:n/seconds,p50ms:samples[Math.ceil(n*.5)-1],p95ms:samples[Math.ceil(n*.95)-1]},null,2));if(statuses[200]!==n)process.exitCode=1;
