import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

/** Create a real workspace project from a filtered gallery and reopen it from the sidebar. */
const base=process.argv[2]
const shots=process.env.TENON_EDITOR_SHOTS
if(shots)await mkdir(shots,{recursive:true})
await browser(false,async({call,script,errors})=>{
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    const until=async expression=>{
        for(let i=0;i<300;i++){
            assert.deepEqual(errors,[])
            try{if(await script(expression))return}catch{}
            await wait(80)
        }
        throw Error(expression+' at '+await script('location.href')+'\n'+await script('document.body.innerText'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const click=selector=>script(`document.querySelector(${JSON.stringify(selector)}).click()`)
    const input=(id,value,event='input')=>script(`(()=>{
        const node=document.getElementById(${JSON.stringify(id)})
        node.value=${JSON.stringify(value)}
        node.dispatchEvent(new Event('${event}'))
    })()`)
    const loaded='document.querySelectorAll(".cover img").length===16&&[...document.querySelectorAll(".cover img")].every(i=>i.naturalWidth>=672)'
    const shot=async name=>{
        await wait(120)
        assert(await script('document.documentElement.scrollWidth<=innerWidth'))
        assert(await script('document.querySelector("#new").getBoundingClientRect().bottom<=innerHeight+1'))
        if(!shots)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'Tenon-Projects'+name+'.png'),Buffer.from(data,'base64'))
    }
    await resize(1440,900)
    await call('Page.navigate',{url:base})
    await until(loaded)
    await shot('')
    await resize(390,844)
    await shot('-Mobile')
    await click('#recent')
    await input('search','mERi')
    await until('document.querySelectorAll("#projects button").length===1')
    assert.equal(await script('document.querySelector("#projects strong").textContent'),'Meridian')
    await input('search','')
    await click('#hide')
    await input('language','en','change')
    await until(loaded)
    await shot('-Mobile-English')
    await resize(1366,768)
    await shot('-English')
    await input('name','Meridian')
    await click('#new')
    await until('document.getElementById("error").textContent.includes("already exists")')
    await click('#categories button:nth-child(3)')
    await until('document.querySelectorAll(".cover").length===4')
    await click('[data-key="scene"]')
    await input('name','New Project')
    await click('#new')
    const ready='document.querySelector("#title")?.textContent==="New Project"'
    await until(ready)
    const entry=await script('location.href')
    assert.match(entry,/^http:\/\/127\.0\.0\.1:\d+\/editor\/\?lang=en$/)
    assert.equal(await script('document.documentElement.lang'),'en')
    await call('Page.navigate',{url:new URL('?lang=en',base).href})
    await until(loaded)
    assert.equal(await script('document.querySelector("#language").value'),'en')
    await input('search','New Project')
    await click('#projects button')
    await until(ready)
    assert.equal(await script('location.href'),entry)
    assert.deepEqual(errors,[])
    console.log('Workspace artwork, responsive layout, search, bilingual labels, creation and reopening OK')
})
