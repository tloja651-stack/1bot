require('dotenv').config();
const express=require('express'),{Pool}=require('pg'),{fork}=require('child_process'),crypto=require('crypto'),path=require('path');
const secret=process.env.SYSTEM_SECRET;if(!secret||secret.length<24||!process.env.DATABASE_URL)throw Error('Configure SYSTEM_SECRET (24+ caracteres) e DATABASE_URL');
const dbUrl = new URL(process.env.DATABASE_URL);
for (const param of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl', 'uselibpqcompat']) {
    dbUrl.searchParams.delete(param);
}
const pool = new Pool({
    connectionString: dbUrl.toString(),
    ssl: { rejectUnauthorized: false }
});
const key=crypto.scryptSync(secret,'virtual-life-sl-v1',32);
function seal(s){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(s,'utf8'),c.final(),c.getAuthTag()]).toString('base64')}
function open(s){const b=Buffer.from(s,'base64'),c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAuthTag(b.subarray(-16));return Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString()}
let account=null,child=null,online=false,phase='offline',region='',heartbeat=0,retryAt=0,stopping=false,ready=false,queue=Promise.resolve();
function serial(fn){const p=queue.then(fn);queue=p.catch(()=>{});return p}
async function save(a){await pool.query('INSERT INTO single_bot(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data',[JSON.stringify(a)]);account=a}
function config(){return {bot:{firstName:account.first,lastName:account.last,password:open(account.password),start:account.url},home:{url:account.url,autoGoHome:true,autoSit:false},security:{allowedAdminUUIDs:[account.owner],allowedAdminNames:[]},features:{onlyAllowedAdmins:true,allowTeleportLinks:true,allowRlv:false,reconnectMs:90000,regionRecoveryMs:120000},group:{}}}
function start(){if(child||!account?.desired||stopping)return;const cfg=config();const c=fork(path.join(__dirname,'botsl.js'),[],{silent:true,env:{PATH:process.env.PATH,HOME:process.env.HOME,BOT_ID:'1',BOT_CONFIG_B64:Buffer.from(JSON.stringify(cfg)).toString('base64'),SL_AI_ENABLED:'false'}});child=c;online=false;phase='connecting';heartbeat=Date.now();c.stdout.resume();c.stderr.resume();c.on('message',m=>{if(child!==c)return;heartbeat=Date.now();if(m.payload?.region)region=m.payload.region;if(m.type==='SL_ONLINE'){online=true;phase='online'}if(m.type==='SL_OFFLINE'||m.type==='SL_CONNECTING'){online=false;phase=m.payload?.phase||'connecting'}});c.on('error',()=>{phase='process_error'});c.on('exit',()=>{if(child!==c)return;child=null;online=false;phase='offline';retryAt=Date.now()+90000});}
async function stop(){const c=child;if(!c)return;stopping=true;await new Promise(resolve=>{const t=setTimeout(()=>{try{c.kill('SIGKILL')}catch{}},8000);c.once('exit',()=>{clearTimeout(t);resolve()});c.kill('SIGTERM')});stopping=false;online=false;phase='offline'}
function status(){return {ok:true,online:online?1:0,total:account?1:0,phase,region,name:account?account.first+' '+account.last:'',desired:!!account?.desired,owner:account?.owner||'',destination:account?.url||''}}
const app=express();app.use(express.json({limit:'8kb'}));app.use(express.static('public'));app.get('/health',(_,r)=>r.status(ready?200:503).send(ready?'ok':'starting'));
function auth(q,r,n){const a=Buffer.from(String(q.get('X-System-Key')||'')),b=Buffer.from(secret);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return r.sendStatus(403);n()}
app.post('/api/control',auth,(q,r)=>serial(async()=>{if(!ready)return r.sendStatus(503);const b=q.body||{},act=b.action;if(act==='status')return r.json(status());if(account&&b.owner&&b.owner!==account.owner)return r.sendStatus(403);if(act==='add'){if(account)return r.status(409).json({error:'Exclua a conta anterior primeiro'});const names=String(b.name||'').trim().split(/[ .]+/);if(!names[0]||names.length>2||!b.password||!/^[0-9a-f-]{36}$/i.test(b.owner||''))return r.sendStatus(400);await save({first:names[0],last:names[1]||'Resident',password:seal(String(b.password)),owner:b.owner,url:destination(b),desired:true});start()}else{if(!account)return r.sendStatus(404);if(act==='start'){await save({...account,desired:true});start()}else if(act==='stop'){await save({...account,desired:false});await stop()}else if(act==='restart'){await stop();await save({...account,desired:true});start()}else if(act==='delete'){await save({...account,desired:false});await stop();await pool.query('DELETE FROM single_bot WHERE id=1');account=null}else if(act==='location'){const url=destination(b);await save({...account,url});await stop();start()}else if(act==='teleport'){if(!online||!child)return r.sendStatus(409);child.send({type:'GO_HOME'})}else return r.sendStatus(400)}return r.json(status())}).catch(()=>{if(!r.headersSent)r.status(500).json({error:'Falha de operação; verifique configuração do servidor'})}));
function destination(b){if(!b.region||![b.x,b.y,b.z].every(v=>v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=0))throw Error('Local inválido');return 'https://maps.secondlife.com/secondlife/'+encodeURIComponent(b.region)+'/'+[b.x,b.y,b.z].map(v=>Math.round(Number(v))).join('/')}
async function main(){await pool.query('CREATE TABLE IF NOT EXISTS single_bot(id integer PRIMARY KEY CHECK(id=1),data jsonb NOT NULL)');account=(await pool.query('SELECT data FROM single_bot WHERE id=1')).rows[0]?.data||null;ready=true;start();setInterval(()=>serial(async()=>{if(child&&Date.now()-heartbeat>150000)await stop();if(!child&&Date.now()>=retryAt)start()}).catch(()=>{}),15000)}
app.listen(process.env.PORT || 10000, '0.0.0.0', () => {
    main().catch((err) => {
        console.error('Falha ao inicializar banco ou bot:');
        const message = String(err.message || 'Erro desconhecido');
        console.error('Mensagem:', message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DATABASE_URL ocultada]').replaceAll(secret, '[SECRET ocultado]'));
        console.error('Codigo:', err.code || 'SEM_CODIGO');
        process.exit(1);
    });
});

process.on('SIGTERM', () => {
    serial(stop).finally(() => process.exit(0));
});
