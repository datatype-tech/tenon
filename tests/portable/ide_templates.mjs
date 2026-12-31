/** Exercise the same links and template ZIP files used by the public arcade. */
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {browser,navigate,contextChanged} from './chrome.mjs'

const [site,shots,play]=process.argv.slice(2)
const samples={
    crossing:'game/crossing.bid',voyage:'game/voyage.bid',starter:'game.bid',
    celadon:'assets/Stage.film.json',lantern:'assets/tenon.lantern.json',flux:'assets/Flux.tnm',relay:'assets/Relay.tnw',counterform:'assets/Marble.tvg',beacon:'assets/Beacon.tnm',optics:'game.bid',cloister:'assets/Walk.tnw',
    showcase:'game/showcase.bid',duet:'session.bid',coop:'session.bid'
}
const catalogue=['meridian','motion','scene',...Object.keys(samples)]
const titles={crossing:'Ember Crossing',voyage:'Voyage',starter:'First light',beacon:'Beacon',
    celadon:'Celadon',lantern:'Night Quay',flux:'Flux Core',relay:'Arc Relay',counterform:'Counterform',optics:'Afterglow',cloister:'Cloister',showcase:'Tenon Showcase',duet:'Signal Yard',coop:'Signal Yard'}
if(shots)await mkdir(shots,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const evaluate=body=>script('(async()=>{'+body+'})()')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500})
    const capture=async name=>{
        if(!shots)return
        await wait(180)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'Tenon-Templates'+name+'.png'),Buffer.from(data,'base64'))
    }
    async function until(test,limit=500){
        for(let i=0;i<limit;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch(e){if(!contextChanged(e))throw e}
            await wait(100)
        }
        throw Error(test+'\\n'+(await script('document.body.innerText')).slice(-1100))
    }
    async function open(template){
        await script('document.body.dataset.ready=""')
        await navigate(call,()=>call('Page.navigate',{url:site+(template?'?template='+template:'')}))
        await until('document.body?.dataset.ready==="true"')
        await evaluate("window.app=(await import('./core.js')).state")
        if(template){
            assert.equal(await script('app.project.preset'),template)
            assert(await script('app.files.has('+JSON.stringify(samples[template])+')'))
            assert.equal(await script('location.search.startsWith("?project=")'),true)
        }
    }
    async function gallery(){
        await click('#project')
        await click('#popup [title="项目库 · 新建与导入"]')
        await until('document.querySelectorAll(".preset-card").length==='+catalogue.length)
        assert.deepEqual(await script('[...document.querySelectorAll(".preset-card")].map(c=>c.dataset.new).sort()'),
            [...catalogue].sort())
        await until('Array.from(document.querySelectorAll(".preset-card img")).every(i=>i.complete&&i.naturalWidth>0)')
    }
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await resize(1440,900)
    await open('')
    const projects=new Set([await script('app.project.localId')])
    await gallery()
    const archives=await evaluate("const m=await import('./template-gallery.js'),z=await import('./archive.js');"+
        "const keys=[...document.querySelectorAll('.preset-card')].map(b=>b.dataset.new);"+
        "for(const key of keys){const rows=z.unpack(await m.templateBytes(key));if(!rows.some(r=>r.path==='main.bid'))return key}return keys.length")
    assert.equal(archives,catalogue.length)
    const identities=await evaluate("const m=await import('./template-gallery.js'),z=await import('./archive.js');"+
        "const info=(await (await fetch('tree.json')).json()).templates,results=[];"+
        "for(const key of Object.keys(info)){const rows=z.unpack(await m.templateBytes(key));"+
        "if(await m.identify(rows,info)!==key)throw Error(key);const file=rows.find(e=>e.path==='main.bid');"+
        "file.data[0]^=1;if(await m.identify(rows,info))throw Error('Changed script matched');results.push(key)}"+
        "return results.sort()")
    assert.deepEqual(identities,Object.keys(samples).sort())
    await click('[data-kind=game].preset-filter')
    const games=['counterform','crossing','flux','lantern','meridian','relay','starter','voyage']
    assert.deepEqual(await script('[...document.querySelectorAll(".preset-card:not([hidden])")].map(b=>b.dataset.new).sort()'),games)
    await click('[data-kind=all].preset-filter')
    const intact='[...document.querySelectorAll(".preset-card")].every(b=>b.scrollHeight<=b.clientHeight+1)'
    assert(await script(intact),'Clipped desktop template labels')
    await capture('')
    await click('.project-language')
    await until('document.querySelector(".project-hub")?.lang==="en"')
    await until('Array.from(document.querySelectorAll(".preset-card img")).every(i=>i.complete&&i.naturalWidth>0)')
    assert.equal(await script('document.querySelector(".preset-card .bright").textContent'),'Meridian')
    assert(await script(intact),'Clipped English labels')
    await capture('-English')
    await resize(390,844)
    assert(await script(intact),'Clipped narrow English labels')
    await capture('-English-Mobile')
    await click('.project-language')
    await until('document.querySelector(".project-hub")?.lang==="zh-CN"')
    for(const w of [980,740,680,390,320]){
        await resize(w,824)
        await wait(80)
        const width=await script('document.querySelector(".project-hub").scrollWidth')
        assert(width<=w,'Template picker overflow at '+w+'px')
        assert(await script(intact),'Clipped template labels at '+w+'px')
        if(w===390)await capture('-Mobile')
    }
    await resize(1440,900)
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
    await until('!document.querySelector("dialog[open]")')
    for(const key of Object.keys(samples)){
        console.log('Opening',key)
        await open(key)
        projects.add(await script('app.project.localId'))
        if(play&&play!=='all'&&!play.split(',').includes(key))continue
        if(play){
            assert.equal(await script('app.settings.output'),'auto')
            await click('#run')
            await until('window.app?.stats?.frames>0',1100)
            assert.equal(await script('app.stats.renderer'),'wasm-rt')
            const frame=await script('document.querySelector("#game iframe")?.contentDocument.title')
            assert.equal(frame,titles[key]+' · Tenon')
            if(key==='crossing'){
                /** Exercise repeated adaptive-budget updates across Asyncify suspension boundaries. */
                await until('Number(app.stats?.frames)>=24',1200)
                assert.equal(await script('app.stats.state'),'running')
            }
            console.log('Preview',key,frame,await script('[app.stats.frames,app.stats.rays]'))
            if(['voyage','crossing','duet','counterform','relay','flux','lantern','celadon'].includes(key))await capture('-'+key)
            await click('#stop')
            await until('!app.playing')
        }
    }
    await open('crossing')
    const shortcut=await script('app.project.localId')
    await open('crossing')
    assert.equal(await script('app.project.localId'),shortcut)
    await gallery()
    assert.equal(projects.size,Object.keys(samples).length+1)
    assert.equal(await script('document.querySelectorAll(".project-row").length'),projects.size)
    await script("const s=document.querySelector('.local-projects input');s.value='ember';s.oninput()")
    assert.equal(await script('document.querySelectorAll(".project-row:not([hidden])").length'),1)
    console.log(catalogue.length,'archives, local copies, filters and template links OK')
})
