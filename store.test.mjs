import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {store} from './server.mjs'
for(const mode of ['test','live','off'])test(mode+' checkout with offline providers',async t=>{
  const env={RAZORPAY_KEY_ID:'rzp_'+mode+'_demo',RAZORPAY_SECRET:'local',WEBHOOK_SECRET:'offline',
    STORE_DB:':memory:',PUBLIC_ORIGIN:'https://example.org',ADMIN_PASSWORD:'offline-test-1234',
    ENGLISH_FILE_ID:'english',HINGLISH_FILE_ID:'hinglish'}
  const links=[],shares=[]
  const server=store(env,async(url,options)=>{
    const data=JSON.parse(options.body)
    const id='plink_'+links.length
    links.push({...data,id,status:'paid',amount_paid:data.amount})
    return Response.json({id,short_url:'https://rzp.io/demo'})
  },async(sku,email)=>{if(email)shares.push([sku,email])})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+path,options)
  const post=(path,data,signed=false)=>{
    const body=JSON.stringify(data)
    const headers={'Content-Type':'application/json',Origin:env.PUBLIC_ORIGIN}
    if(signed)headers['x-razorpay-signature']=createHmac('sha256',env.WEBHOOK_SECRET).update(body).digest('hex')
    return get(path,{method:'POST',headers,body})
  }
  for(const path of ['/admin.html','/private-guides/AI-Future-Space.zip','/.env','/samples/gemini.pdf','/server.mjs','/drive-links.js'])assert.equal((await get(path)).status,404)
  assert.equal((await get('/api/report')).status,401)
  assert.equal((await post('/api/event',{page:'home',event:'view'})).status,200)
  const order={email:'buyer@example.org',sku:'english',amount:1,consent:true}
  if(mode==='off'){
    assert.equal((await post('/api/order',order)).status,503)
    return
  }
  assert.equal((await post('/api/order',{...order,consent:false})).status,400)
  for(const [index,sku] of ['english','hinglish'].entries()){
    assert.equal((await post('/api/order',{...order,sku})).status,200)
    const link=links[index]
    assert.equal(link.amount,index?59900:49900)
    const payment={id:'pay_'+index,amount:1,currency:'INR',status:'captured'}
    const event={event:'payment_link.paid',payload:{payment_link:{entity:link},payment:{entity:payment}}}
    assert.equal((await post('/api/webhook',event,true)).status,400)
    payment.amount=link.amount
    assert.equal((await post('/api/webhook',event)).status,401)
    assert.equal(shares.length,mode==='live'?index:0)
    for(let i=0;i<2;i++)assert.equal((await post('/api/webhook',event,true)).status,200)
  }
  assert.deepEqual(shares,mode==='live'?[['english',order.email],['hinglish',order.email]]:[])
  const report=await (await get('/api/report',{headers:{Authorization:'Basic '+Buffer.from('admin:'+env.ADMIN_PASSWORD).toString('base64')}})).json()
  assert.equal(report.events[0].n,1)
  assert.equal(report.totals[0].revenue,109800)
  assert.equal(report.orders.length,2)
})
