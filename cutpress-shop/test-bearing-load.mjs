import app from './worker.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const env={ASSETS:{fetch:async req=>new Response(fs.readFileSync('../dist'+new URL(req.url).pathname))}}
const fetchShop=(path,headers={})=>app.fetch(new Request('https://cutpress.net'+path,{headers}),env)
for(const lang of ['', 'en/']){
 const html=fs.readFileSync('../dist/shop/'+lang+'index.html','utf8')
 const section=html.split('id="bearing-load"')[1].split('</section>')[0]
 assert(!section.includes('checkbox'))
 const paths=[...section.matchAll(/src="(\/shop\/free\/bearing-load\/[^"]+)"/g)].map(m=>m[1])
 assert.equal(paths.length,4)
 for(const path of paths){
   const response=await fetchShop(path)
   assert.equal(response.status,200)
   const bytes=fs.readFileSync('../dist'+path)
   assert(Buffer.from(await response.arrayBuffer()).equals(bytes))
   if(path.endsWith('.mp3')){
     const part=await fetchShop(path,{Range:'bytes=-256'})
     assert.equal(part.status,206)
     assert(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(-256)))
   }
 }
}
assert.equal((await fetchShop('/shop/free/bearing-load/unknown.mp3')).status,404)
console.log('PASS free EP, JA/EN, full audio, range and artwork')
