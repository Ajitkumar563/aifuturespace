import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {driveClient} from './drive.mjs'

const prices={english:499,hinglish:599}
const publicFiles=new Set(['index.html','products.html','home.css','interview.css','interview.js','privacy.html'])
const equal=(a,b)=>a.length===b.length && timingSafeEqual(a,b)
const read=file=>readFileSync(new URL(file,import.meta.url))
const day=86400000

export function store(env,request=fetch,drive=null){
  const test=env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')
  const live=env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')
  const active=Boolean((test||live)&&env.RAZORPAY_SECRET&&env.WEBHOOK_SECRET&&env.STORE_DB&&env.ADMIN_PASSWORD?.length>=16&&env.PUBLIC_ORIGIN?.startsWith('https://'))
  const files={english:env.ENGLISH_FILE_ID,hinglish:env.HINGLISH_FILE_ID}
  if(active && live){
    if(!files.english||!files.hinglish||files.english===files.hinglish)throw Error('Two different private PDF IDs required')
    drive??=driveClient(env.GOOGLE_KEY_PATH,files)
  }
  const db=new DatabaseSync(env.STORE_DB||'store.sqlite')
  db.exec(`
    CREATE TABLE IF NOT EXISTS events(day TEXT,page TEXT,event TEXT,n INTEGER,PRIMARY KEY(day,page,event));
    CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,created INTEGER,sku TEXT,email TEXT,phone TEXT,
      amount INTEGER,mode TEXT,link TEXT UNIQUE,status TEXT,payment TEXT UNIQUE);
  `)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const all=(sql,...args)=>db.prepare(sql).all(...args)
  const mode=test?'test':'live'
  function cleanup(){
    run("DELETE FROM orders WHERE created<? AND status IN ('pending','creating','failed')",Date.now()-7*day)
    run("DELETE FROM events WHERE day<date('now','-90 days')")
  }
  cleanup()
  // One worker per persistent database. Serialize grants to the same Drive file.
  let queue=Promise.resolve()
  function deliver(){
    queue=queue.then(async()=>{
      if(!active||!live)return
      for(const order of all("SELECT * FROM orders WHERE status='paid' AND mode='live'")){
        try{
          await drive(order.sku,order.email)
          run("UPDATE orders SET status='shared' WHERE id=?",order.id)
        }catch{console.error('Drive sharing pending for order',order.id)}
      }
    }).catch(()=>console.error('Delivery worker failed'))
    return queue
  }
  const limits=new Map()
  function limited(key,limit){
    const now=Date.now()
    if(!limits.has(key)||limits.get(key).until<now)limits.set(key,{n:0,until:now+60000})
    return ++limits.get(key).n>limit
  }
  const server=createServer(async(req,res)=>{
    const path=req.url.split('?')[0]
    const send=(code,data,type='application/json')=>{
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'})
      res.end(typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data))
    }
    try{
      if(req.method==='GET'){
        const file=path==='/'?'index.html':path.slice(1)
        if(publicFiles.has(file))return send(200,read(file),file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'text/html')
        if(path==='/api/status')return send(200,{prices:active?prices:{},test:!!test})
        if(path==='/admin'||path==='/api/report'){
          if(!(env.ADMIN_PASSWORD?.length>=16))return send(404,{})
          const expected='Basic '+Buffer.from('admin:'+env.ADMIN_PASSWORD).toString('base64')
          if(!equal(Buffer.from(req.headers.authorization||''),Buffer.from(expected))){
            res.setHeader('WWW-Authenticate','Basic realm="Store"')
            return send(401,{})
          }
          if(path==='/admin')return send(200,read('admin.html'),'text/html')
          return send(200,{events:all("SELECT day,page,event,n FROM events WHERE day>=date('now','-29 days') ORDER BY day DESC"),
            totals:all("SELECT mode,count(*) sales,sum(amount) revenue FROM orders WHERE status IN ('shared','paid','test-paid') GROUP BY mode"),
            orders:all("SELECT id,created,sku,email,phone,amount,mode,status,payment FROM orders ORDER BY created DESC LIMIT 100")})
        }
        return send(404,{})
      }
      if(req.method!=='POST'||!['/api/order','/api/event','/api/webhook'].includes(path))return send(404,{})
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return send(415,{})
      const webhook=path==='/api/webhook'
      if(!webhook){
        const origin=env.PUBLIC_ORIGIN||'http://localhost:'+(env.PORT||3000)
        if(req.headers.origin!==origin)return send(403,{})
        if(limited(req.socket.remoteAddress+path,path==='/api/event'?600:40))return send(429,{})
      }
      const chunks=[]
      let size=0
      for await(const chunk of req){
        size+=chunk.length
        if(size>(webhook?131072:2048))return send(413,{})
        chunks.push(chunk)
      }
      const raw=Buffer.concat(chunks)
      if(webhook){
        if(!active)return send(503,{})
        const sig=createHmac('sha256',env.WEBHOOK_SECRET).update(raw).digest('hex')
        if(!equal(Buffer.from(sig),Buffer.from(req.headers['x-razorpay-signature']||'')))return send(401,{})
      }
      let body
      try{body=JSON.parse(raw)}catch{return send(400,{})}
      if(!body||typeof body!=='object')return send(400,{})
      if(path==='/api/event'){
        const {event,page}=body
        if(!['view','library','preview','whatsapp','english','hinglish'].includes(event)||!['home','store'].includes(page))return send(400,{})
        run("INSERT INTO events VALUES(date('now'),?,?,1) ON CONFLICT(day,page,event) DO UPDATE SET n=n+1",page,event)
        return send(200,{ok:true})
      }
      if(!active)return send(503,{})
      if(webhook){
        if(body.event!=='payment_link.paid')return send(200,{})
        const link=body.payload?.payment_link?.entity
        const payment=body.payload?.payment?.entity
        if(typeof link?.id!=='string')return send(400,{})
        const [order]=all('SELECT * FROM orders WHERE link=? AND mode=?',link.id,mode)
        if(!order)return send(200,{})
        if(link.reference_id!==order.id||link.status!=='paid'||link.currency!=='INR'||
           link.amount!==order.amount||link.amount_paid!==order.amount||payment?.status!=='captured'||
           payment.amount!==order.amount||payment.currency!=='INR'||!payment.id)return send(400,{})
        const result=run("UPDATE orders SET status=?, payment=? WHERE id=? AND status='pending'",
          test?'test-paid':'paid',payment.id,order.id)
        if(result.changes)void deliver()
        return send(200,{ok:true})
      }
      const {sku,email,phone='',consent}=body
      if(!['english','hinglish'].includes(sku)||consent!==true||typeof email!=='string'||email.length>254||
         !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof phone!=='string'||(phone&&!/^\+[1-9]\d{6,14}$/.test(phone)))return send(400,{})
      if(live)await drive(sku)
      const id=randomUUID(),amount=prices[sku]*100
      run('INSERT INTO orders VALUES(?,?,?,?,?,?,?,NULL,?,NULL)',id,Date.now(),sku,email.toLowerCase(),phone,amount,mode,'creating')
      const auth=Buffer.from(env.RAZORPAY_KEY_ID+':'+env.RAZORPAY_SECRET).toString('base64')
      const response=await request('https://api.razorpay.com/v1/payment_links',{
        method:'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/json'},
        body:JSON.stringify({amount,currency:'INR',accept_partial:false,reference_id:id,
          expire_by:Math.floor(Date.now()/1000)+3600,description:'FDE 100 questions - '+sku,
          customer:{email,...(phone?{contact:phone}:{})},notify:{sms:false,email:false}}),
        signal:AbortSignal.timeout(12000)})
      const data=await response.json()
      if(!response.ok||!data.id||!/^https:\/\/(rzp\.io|rzp\.io\.in|razorpay\.com)\//.test(data.short_url)){
        run("UPDATE orders SET status='failed' WHERE id=?",id)
        return send(502,{})
      }
      run("UPDATE orders SET link=?,status='pending' WHERE id=?",data.id,id)
      return send(200,{url:data.short_url})
    }catch{return send(503,{})}
  })
  const timer=setInterval(()=>{
    for(const [key,value] of limits)if(value.until<Date.now())limits.delete(key)
    cleanup()
    void deliver()
  },300000)
  timer.unref()
  server.once('close',()=>{clearInterval(timer);queue.finally(()=>db.close())})
  void deliver()
  return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  store(process.env).listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1')
}
