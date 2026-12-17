import {chromium} from "playwright"
import assert from "node:assert/strict"
const browser=await chromium.launch()
try {
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.on('console',m=>console.log(m.text().slice(0,220)))
 page.on('pageerror',e=>console.error(e))
 await page.goto('http://127.0.0.1:8111/')
 const result=await page.evaluate(async()=>{
   const urls=['https://api.github.com/repos/nanomena/mikiri/releases/assets/894369527','https://github.com/nanomena/mikiri/releases/download/v2612/riichi-3p-2612.safetensors']
   const api=await import('./js/ai.js')
   for(const url of urls){
     try {
       const r=await fetch(url,{headers:{Accept:'application/octet-stream'},credentials:'omit',referrerPolicy:'no-referrer'})
       console.log('CORS',r.status,r.headers.get('content-type'))
       if(r.ok){
         const bytes=new Uint8Array(await r.arrayBuffer())
         const digest=await api.sha256(bytes)
         console.log('sha',digest,bytes.length)
         if(digest==='a5e36dd77e476705a3f0f54f508a3d48d8472cf13945b261e148e90afb12ac24')return true
       }
     }catch(e){console.log('Unavailable',e.message)}
   }
   return false
 })
 console.log('Direct official fetch',result)
} finally {await browser.close()}
