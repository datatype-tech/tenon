/** Launch both bundled tools from the installed game library and read back its current native run. */
import assert from 'node:assert/strict'
import {writeFile,mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {join} from 'node:path'
import {browser,navigate} from './chrome.mjs'

const [url,platform,out]=process.argv.slice(2)
if(out)await mkdir(out,{recursive:true})
await browser(false,async({call,script,newPage,errors})=>{
    const waitFor=async(evaluate,expression,ms=27000)=>{
        const deadline=Date.now()+ms
        while(Date.now()<deadline){
            assert.deepEqual(errors,[])
            if(await evaluate(expression))return
            await wait(120)
        }
        throw Error(expression+' '+await evaluate('document.body.innerText.slice(-500)'))
    }
    const shot=async(send,name)=>{
        if(!out)return
        await wait(220)
        const {data}=await send('Page.captureScreenshot',{format:'png'})
        await writeFile(join(out,platform+'-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const resize=(send,width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const click=id=>script('document.getElementById("'+id+'").click()')
    const change=(id,text)=>script('((s)=>{s.value="'+text+'";s.dispatchEvent(new Event("change"))})(document.getElementById("'+id+'"))')
    for(const group of ['Page','Runtime','Log'])await call(group+'.enable')
    await resize(call,1200,920)
    await navigate(call,()=>call('Page.navigate',{url}))
    await waitFor(script,'document.querySelectorAll("#list button").length===13')
    await click('adapter')
    await waitFor(script,'!document.getElementById("adapterBuild").disabled')
    assert(await script('!document.getElementById("adapterTools").hidden'))
    await shot(call,'adapter')
    await resize(call,320,770)
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth)(document.getElementById("adapterDialog"))'))
    await shot(call,'adapter-320')
    await resize(call,1200,920)
    await script('window.open=()=>null')
    await click('adapterBuild')
    const link='document.querySelector("#adapterLaunch a")?.href'
    await waitFor(script,link)
    const builder=await script(link)
    assert.notEqual(new URL(builder).origin,new URL(url).origin)
    const tab=await newPage(builder)
    try{
        await resize(tab.call,1020,820)
        await waitFor(tab.script,'!!document.querySelector("#version")?.textContent')
        assert.equal(await tab.script('document.getElementById("language").value'),'zh')
        assert.equal(await tab.script('document.getElementById("project").value'),'')
        assert.match(await tab.script('document.getElementById("file").textContent'),platform==='windows'?/tenon_ngx.dll/:/libtenon_ngx.so/)
        await shot(tab.call,'builder')
        await click('adapterBuild')
        await waitFor(script,link)
        assert.equal(await script(link),builder)
        console.log('Adapter builder launched in Chinese and the original session was reused')
    }finally{
        await tab.script('document.getElementById("close").click()')
        await wait(420)
        await tab.close().catch(()=>{})
    }
    await click('adapterClose')
    await click('benchmark')
    await waitFor(script,'!document.getElementById("benchClose").disabled')
    const review='document.getElementById("benchReview")'
    assert(await script('!'+review+'.hidden'))
    assert(!new URL(await script(review+'.href')).searchParams.has('report'))
    await change('benchHeight','270')
    await click('benchAction')
    await waitFor(script,'document.getElementById("benchPhase").dataset.phase==="done"',194000)
    await shot(call,'ready')
    const address=await script(review+'.href')
    assert.equal(new URL(address).searchParams.get('report'),'1')
    assert.equal(new URL(address).origin,new URL(url).origin)
    const reader=await newPage(address)
    try{
        await resize(reader.call,1180,910)
        await waitFor(reader.script,'document.querySelectorAll(".budget-run").length===1')
        assert.equal(await reader.script('document.querySelectorAll(".budget-trace i").length'),40)
        assert.equal(await reader.script('document.querySelectorAll(".evidence-pass").length'),1)
        const game=await script('document.querySelector("[data-game][aria-pressed=true]")?.dataset.game')
        if(game)assert.match(await reader.script('document.querySelector(".budget-game").textContent'),new RegExp(game))
        await shot(reader.call,'review')
        const requests=await reader.script('performance.getEntriesByType("resource").map(r=>new URL(r.name).origin)')
        assert(requests.length>0&&requests.every(origin=>origin===new URL(url).origin))
        await reader.script('((s)=>{s.value="en";s.dispatchEvent(new Event("change"))})(document.getElementById("locale"))')
        await waitFor(reader.script,'document.querySelectorAll(".budget-run").length===1')
        await resize(reader.call,375,820)
        assert(await reader.script('document.documentElement.scrollWidth<=innerWidth'))
        await shot(reader.call,'mobile')
    }finally{await reader.close()}
    await click('benchClose')
    await click('close')
    console.log('Local report loaded with 40 samples, no third-party requests, English and Chinese layouts OK')
})
