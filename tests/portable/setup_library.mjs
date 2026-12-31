import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

const [url,platform,images,mode]=process.argv.slice(2)
await browser(false,async({call,script,errors})=>{
    const until=async expression=>{
        for(let i=0;i<240;i++){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(100)
        }
        throw Error('Timeout '+expression+' '+await script('document.body.innerText'))
    }
    const click=key=>script('document.querySelector('+JSON.stringify(key)+').click()')
    const input=key=>script('el("language").value='+JSON.stringify(key)+';el("language").dispatchEvent(new Event("change"))')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const shot=async name=>{
        await wait(230)
        assert.equal(await script('document.documentElement.scrollWidth'),await script('document.documentElement.clientWidth'))
        const invalid=await script(`[...el('actions').children].filter(button=>{
            const rect=button.getBoundingClientRect(),focus=el('focus').getBoundingClientRect()
            const visible=[...button.children].some(child=>child.getBoundingClientRect().width>=10)
            return !visible||rect.right>focus.right+1||rect.left<focus.left-1||rect.width<36
        }).map(button=>button.id)`)
        assert.deepEqual(invalid,[],name)
        if(!images)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,'library-'+platform+'-'+name+'.png'),Buffer.from(data,'base64'))
    }
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await resize(1180,800)
    await call('Page.navigate',{url})
    await until('document.querySelectorAll("#list button").length===13')
    await script('window.el=id=>document.getElementById(id)')
    await until('[...document.images].every(i=>i.complete&&i.naturalWidth>0)')
    assert.equal(await script('el("title").textContent'),'子午庭')
    assert.equal(await script('el("saves").getAttribute("aria-label")'),'打开存档文件夹')
    if(mode==='--records')assert.equal(await script('el("record").innerText'),'最佳  8.65 秒')
    await shot('zh')
    assert.equal(await script('document.querySelectorAll("#list button[aria-pressed=true]").length'),1)
    for(const [i,title] of ['子午庭','烬渡','逐潮','对影','环跃','熔核','信标庭院','林廊','灯塔漫游','排练场','余晖','交互展厅','夜港灯笼'].entries()){
        await click('#list button:nth-child('+(i+1)+')')
        assert.equal(await script('el("title").textContent'),title)
        await until('el("cover").complete&&el("cover").naturalWidth>0')
        assert(await script('el("keys").innerText.length>5'))
        if(title==='夜港灯笼')await shot('lantern')
        if(title==='熔核'){
            assert.match(await script('el("keys").innerText'),/护盾冲击/)
            await shot('flux')
        }
        if(mode==='--records'){
            const best=title==='夜港灯笼'?'5.20 秒':['8.65 秒','1618 分','8.08 秒','12 步','11.22 秒','11.85 秒'][i]
            assert.equal(await script('el("record").hidden'),!best)
            if(best)assert.equal(await script('el("record").textContent'),'最佳  '+best)
        }
    }
    const key=button=>script(`document.querySelector('#list [aria-pressed=true]').dispatchEvent(
        new KeyboardEvent('keydown',{key:'${button}'}))`)
    const current=()=>script(`[...el('list').children].filter(row=>row.tabIndex===0).map(row=>row.dataset.game)`)
    await resize(840,612)
    await key('Home')
    assert.deepEqual(await current(),['meridian'])
    await key('End')
    assert.deepEqual(await current(),['lantern'])
    assert(await script(`document.activeElement===el('list').lastElementChild&&
        el('list').lastElementChild.getBoundingClientRect().bottom<=innerHeight+1&&
        el('actions').getBoundingClientRect().bottom<=innerHeight+1&&!scrollY`))
    await key('ArrowDown')
    assert.deepEqual(await current(),['meridian'])
    await resize(640,844)
    await key('ArrowDown')
    assert.deepEqual(await current(),['voyage'])
    await key('ArrowLeft')
    assert.deepEqual(await current(),['crossing'])
    await resize(1180,800)
    await script('window.scrollTo(0,0)')
    await click('[data-game=voyage]')
    await script('document.querySelector("[data-game=voyage]").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown"}))')
    assert.equal(await script('el("title").textContent'),'对影')
    await shot('counterform')
    await input('en')
    assert.equal(await script('el("title").textContent'),'Counterform')
    assert.match(await script('el("keys").innerText'),/left dial/)
    assert.equal(await script('el("saves").title'),'Open save folder')
    if(mode==='--records')assert.equal(await script('el("record").textContent'),'Best  12 moves')
    await shot('en')
    for(const w of [971,921,920,741,740,580,513,512,390,361,360,320]){
        await resize(w,844)
        await shot('en-'+w)
    }
    await resize(390,844)
    await input('zh')
    await shot('mobile')
    if(platform==='linux'&&mode!=='--preview'){
        await resize(1180,800)
        await click('#edit')
        let peer
        for(let k=0;k<200&&!peer;k++){
            await wait(100)
            const {targetInfos}=await call('Target.getTargets')
            peer=targetInfos.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:18791/'))
        }
        assert(peer,await script('el("notice").textContent'))
        assert.equal(new URL(peer.url).searchParams.get('lang'),'zh')
        assert.equal((await fetch(new URL('/template-counterform.zip',peer.url))).status,200)
        if(mode==='--run'){
            await click('#run')
            await until('el("run").innerText==="运行中"')
            await wait(650)
            assert(await script('el("run").disabled'))
            await shot('running')
        }
    }
    assert.deepEqual(errors,[])
    console.log('Library',platform,'13 covers, input, localization and responsive layout verified',mode||'')
    await click('#close')
})
