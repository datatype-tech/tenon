import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'

/** A full-page scroll may reuse a larger candidate after resizing, so start a clean profile per viewport. */
const [base,dest]=process.argv.slice(2)
for(const [width,height,ratio,lang] of [[1440,860,1,''],[390,844,1,'en.html'],[393,852,3,'']]){
    await browser(false,async({call,script,errors})=>{
        for(const name of ['Page','Runtime','Log','Network'])await call(name+'.enable')
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:ratio,mobile:width<480})
        await call('Page.navigate',{url:new URL(lang,base).href})
        const count=13
        for(let i=0;i<500;i++){
            const ready=await script('document.querySelectorAll("picture").length===13 && document.readyState==="complete"')
            if(ready)break
            await wait(30)
        }
        const data=await script(`(async()=>{
            const links=[...document.querySelectorAll('main picture img')]
            for(const img of links)img.loading='eager'
            await Promise.all(links.map(img=>img.decode()))
            const files=performance.getEntriesByType('resource')
            return links.map(img=>{
                const p=files.find(e=>e.name===img.currentSrc)
                const fallback=files.find(e=>e.name===img.src)
                const name=new URL(img.currentSrc).pathname
                const choices=img.previousElementSibling.srcset.split(', ').map(s=>s.split(' '))
                return {name,source:img.src,fallback:!!fallback,bytes:p?.encodedBodySize,
                    selected:choices.find(x=>x[0]===name)?.[1],rect:img.getBoundingClientRect().width}
            })
        })()`)
        assert.equal(data.length,count)
        for(const row of data){
            assert.match(row.name,/^\/covers\/[0-9a-f]{64}\.webp$/)
            assert(row.bytes>0&&row.rect>0&&row.selected&&!row.fallback,JSON.stringify(row))
        }
        if(width===390)assert(data.filter(x=>x.selected==='512w').length>=11)
        assert.equal(await script('document.documentElement.scrollWidth<=innerWidth'),true)
        assert.deepEqual(errors,[])
        const bytes=data.reduce((s,row)=>s+row.bytes,0)
        console.log(JSON.stringify({width,height,ratio,bytes,choices:data.map(v=>v.selected)}))
        if(dest){
            await writeFile(join(dest,'covers-'+width+'.json'),JSON.stringify(data,null,2))
            const {data:image}=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(dest,'First-'+width+'.png'),Buffer.from(image,'base64'))
        }
    })
}
