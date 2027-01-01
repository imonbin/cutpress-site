// R2 の中で販売用の曲を置いている場所（アップロードしたときのフォルダのまま）
const RITUAL='05_Ritual_Protocol_20_FLAC/',MASTERS='cutpress-private-audio/masters/',MP3='mp3/'
// 1曲まるごとの試聴用（96kbps の軽いMP3）。販売用とは別のファイル
const LISTEN='listen/'
const withdrawn=new Set(['six-tatami-signal-001','six-tatami-signal-002','six-tatami-signal-003'])
const FORMATS={
 flac:{dir:id=>id.startsWith('ritual-protocol-')?RITUAL:MASTERS,type:'audio/flac'},
 mp3:{dir:()=>MP3,type:'audio/mpeg'}
}
// 購入を止める国：EU27か国とイギリス（VATの手続きをしていないため。モナコMCはフランス、マン島IMはイギリスと同じ扱い）
// 国が分からない接続（T1・XX）も止める。試聴と、購入済みのダウンロードは国で止めない
const NO_SALE=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB MC IM T1 XX'.split(' '))
const fileKey=(id,f)=>FORMATS[f].dir(id)+id+'.'+f
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
const reply=(code,value={})=>Response.json(value,{status:code,headers})
const random=()=>crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')
// Stripe の仕様変更で急に動かなくならないよう、確認済みの版に固定する
const STRIPE_VERSION='2026-09-30.endive'
async function stripe(env,path,body){
 const res=await fetch('https://api.stripe.com/v1/checkout/sessions'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Stripe-Version':STRIPE_VERSION},body,signal:AbortSignal.timeout(15000)})
 if(!res.ok){const e=await res.json().catch(()=>({}));throw Error('Stripe '+res.status+' '+(e.error?.code||e.error?.type||''))}
 return res.json()
}
async function handle(req,env){
 const u=new URL(req.url),p=u.pathname,store=env.VAULT
 if(p==='/shop/en')return Response.redirect(u.origin+'/shop/en/'+u.search,308)
 if(p==='/shop')return Response.redirect(u.origin+'/shop/'+u.search,308)
 if(!p.startsWith('/shop/'))return reply(404)
 const endpoint=p.slice(6)
 if(endpoint.startsWith(LISTEN)&&withdrawn.has(endpoint.slice(LISTEN.length)))return reply(404)
 // 本番にテスト鍵が入ると、テスト用カードで曲を受け取れてしまうので、鍵の種類を確かめる
 const key=(env.STRIPE_TEST?/^(sk|rk)_test_/:/^(sk|rk)_live_/).test(env.STRIPE_SECRET_KEY||'')
 const ready=Boolean(env.SALES==='on'&&store&&key&&u.origin===env.ORIGIN&&u.protocol==='https:')
 const region=Boolean(req.cf?.country)&&!NO_SALE.has(req.cf.country)
 if(endpoint==='free/bearing-load/bearing-load.png')return env.ASSETS.fetch(req)
 if(['free/bearing-load/01_Blind_Torque.mp3','free/bearing-load/02_Shear_Pin.mp3','free/bearing-load/03_Below_Grade.mp3'].includes(endpoint)){
  if(!playing(req))return reply(403)
  return audio(req,env,u)
 }
 if(endpoint==='status')return reply(200,{active:ready&&region,key,region})
 if(endpoint==='listen')return listenable(store)
 if(/^listen\/[a-z0-9-]+$/.test(endpoint))return listen(req,store,endpoint.slice(7))
 if(endpoint==='checkout'){
  if(!ready)return reply(503)
  if(!region)return reply(451)
  if(req.method!=='POST'||req.headers.get('origin')!==env.ORIGIN||req.headers.get('content-type')!=='application/json')return reply(403)
  const len=Number(req.headers.get('content-length'))
  if(!len||len>4096)return reply(413)
  const ids=await req.json().catch(()=>null)
  if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length)return reply(400)
  const catalog=await (await env.ASSETS.fetch(u.origin+'/shop/catalog.json')).json()
  const tracks=new Map(catalog.flatMap(r=>r.tracks.map(t=>[t.id,t.title])))
  if(ids.some(id=>!tracks.has(id)))return reply(400)
  // FLAC と MP3 の両方がそろっている曲だけ売る
  const lists=await Promise.all([RITUAL,MASTERS,MP3].map(prefix=>store.list({prefix,limit:1000})))
  const files=new Set(lists.flatMap(l=>l.objects).filter(x=>x.size>0).map(x=>x.key))
  if(ids.some(id=>Object.keys(FORMATS).some(f=>!files.has(fileKey(id,f)))))return reply(409)
  const en=u.searchParams.get('lang')==='en',home=u.origin+(en?'/shop/en/':'/shop/')
  const token=random(),body=new URLSearchParams({mode:'payment','allowed_payment_method_types[0]':'card','adaptive_pricing[enabled]':'false',success_url:home+'#order='+token,cancel_url:home,'metadata[store]':'cutpress60',locale:en?'en':'ja',expires_at:Math.floor(Date.now()/1000)+3600,'custom_text[submit][message]':en?'After payment, save the URL of the page that opens. Downloads are available for 72 hours from when the order was created.':'お支払い後に開くページのURLを保存してください。ダウンロードできるのは注文の作成から72時間です。'})
  ids.forEach((id,i)=>{
   const l='line_items['+i+']'
   body.set(l+'[quantity]',1)
   body.set(l+'[price_data][currency]','jpy')
   body.set(l+'[price_data][unit_amount]',50)
   body.set(l+'[price_data][product_data][name]','Shyko-ne / '+tracks.get(id))
  })
  const s=await stripe(env,'',body)
  if(!s.id||!s.url)throw Error()
  await store.put('orders/'+token,JSON.stringify({session:s.id,items:ids,expires:Date.now()+72*3600000}))
  return reply(200,{url:s.url})
 }
 if(endpoint==='download'||endpoint==='order'){
  const token=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
  if(!store||!token||!key||req.method!=='GET')return reply(403)
  const order=await store.get('orders/'+token)
  if(!order)return reply(403)
  const {session,items,expires}=await order.json(),id=u.searchParams.get('id'),format=u.searchParams.get('format')||'flac'
  if(Date.now()>=expires||endpoint==='download'&&(!items.includes(id)||!Object.hasOwn(FORMATS,format)))return reply(403)
  const s=await stripe(env,'/'+encodeURIComponent(session)+'?expand[]=payment_intent.latest_charge')
  const c=s.payment_intent?.latest_charge
  if(s.id!==session||s.status!=='complete'||s.payment_status!=='paid'||s.currency!=='jpy'||s.amount_total!==50*items.length||s.metadata?.store!=='cutpress60'||!c?.paid||c.amount_refunded!==0||c.disputed)return reply(403)
  if(endpoint==='order')return reply(200,{items,expires})
  const obj=await store.get(fileKey(id,format))
  if(!obj)return reply(404)
  return new Response(obj.body,{headers:{...headers,'Content-Type':FORMATS[format].type,'Content-Disposition':'attachment; filename="'+id+'.'+format+'"'}})
 }
 if(!/^(|en\/|catalog\.json|banners\.json|art\/[a-z0-9-]+\.jpg|art\/shop-hero-[a-z0-9-]+\.(?:webp|png)|audio\/[A-Za-z0-9_-]+\.mp3)$/.test(endpoint))return reply(404)
 if(endpoint==='banners.json'){
  const res=await env.ASSETS.fetch(req),h=new Headers(res.headers)
  h.set('Cache-Control','no-store')
  return new Response(res.body,{status:res.status,headers:h})
 }
 if(!endpoint.endsWith('.mp3'))return env.ASSETS.fetch(req)
 return audio(req,env,u)
}
// 試聴はページのプレーヤーからだけ。URLを直接開く、別サイトに埋め込む、保存する操作は断る（完全な防止ではない）
const playing=req=>{
 const dest=req.headers.get('sec-fetch-dest'),site=req.headers.get('sec-fetch-site')
 return site!=='cross-site'&&!['document','iframe','frame','embed','object'].includes(dest)
}
// 試聴できる曲の番号。ファイルを listen/ に入れると自動で増える
async function listenable(store){
 const ids=[];let cursor
 if(store)do{
  const l=await store.list({prefix:LISTEN,limit:1000,cursor})
  for(const x of l.objects)if(x.size>0&&x.key.endsWith('.mp3'))ids.push(x.key.slice(LISTEN.length,-4))
  cursor=l.truncated?l.cursor:null
 }while(cursor)
 return Response.json(ids.filter(id=>!withdrawn.has(id)),{headers:{...headers,'Cache-Control':'public, max-age=60'}})
}
async function listen(req,store,id){
 if(req.method!=='GET'&&req.method!=='HEAD')return reply(405)
 if(!playing(req))return reply(403)
 const key=LISTEN+id+'.mp3',info=await store?.head(key)
 if(!info)return reply(404)
 const size=info.size,h={...headers,'Cache-Control':'private, max-age=3600','Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Disposition':'inline','Cross-Origin-Resource-Policy':'same-origin'}
 const m=req.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/),part=m&&(m[1]||m[2])
 const start=!part?0:m[1]?Number(m[1]):Math.max(0,size-Number(m[2])),end=part&&m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1
 if(start>=size||start>end)return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+size}})
 h['Content-Length']=String(end-start+1)
 if(part)h['Content-Range']='bytes '+start+'-'+end+'/'+size
 if(req.method==='HEAD')return new Response(null,{status:part?206:200,headers:h})
 const obj=await store.get(key,{range:{offset:start,length:end-start+1}})
 return obj?new Response(obj.body,{status:part?206:200,headers:h}):reply(404)
}
// iPhone の再生とシークには部分読み込み（Range）が要るが、静的ファイルの配信は対応していないのでここで切り出す
async function audio(req,env,u){
 if(req.method!=='GET'&&req.method!=='HEAD')return reply(405)
 const res=await env.ASSETS.fetch(new Request(u.origin+u.pathname))
 if(!res.ok)return reply(404)
 const h={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}
 const m=req.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/)
 if(!m||!m[1]&&!m[2])return new Response(req.method==='HEAD'?null:res.body,{headers:h})
 const data=await res.arrayBuffer(),size=data.byteLength
 const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2])),end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1
 if(start>=size||start>end)return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+size}})
 return new Response(req.method==='HEAD'?null:data.slice(start,end+1),{status:206,headers:{...h,'Content-Range':'bytes '+start+'-'+end+'/'+size}})
}
export default {async fetch(req,env){try{return await handle(req,env)}catch(e){console.error('shop:',e?.message);return reply(502)}}}
