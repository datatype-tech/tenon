import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

/** Inspect a staged or live portal and capture its actual responsive layouts in Chromium. */
const [base,dest,mode]=process.argv.slice(2)
const exhibits=['beacon','cloister','counterform','crossing','duet','flux','motion','optics','relay','showcase','voyage']
const routes=exhibits.map(name=>'/play/'+name+'/')
if(dest)await mkdir(dest,{recursive:true})
await browser(false,async({call,script,errors})=>{
    for(const s of ['Page','Runtime','Log'])await call(s+'.enable')
    const until=async(expression,seconds=30)=>{
        const end=Date.now()+seconds*1000
        while(Date.now()<end){
            assert.deepEqual(errors,[])
            try{if(await script(expression))return}catch{}
            await wait(90)
        }
        throw Error('Timed out while checking '+expression+' on '+await script('location.href'))
    }
    const visit=async path=>{
        const url=new URL(path,base).href
        const response=await call('Page.navigate',{url})
        if(response.errorText)throw Error(response.errorText)
        await until(`location.href===${JSON.stringify(url)} && document.readyState==="complete"`)
        await script('document.fonts.ready.then(()=>true)')
    }
    const resize=async(width,height)=>{
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=480})
        await wait(100)
        const actual=await script('document.documentElement.scrollWidth')
        assert(actual<=width,'Unexpected horizontal scroll at '+width+': '+actual)
    }
    const capture=async(name,full=false)=>{
        if(!dest)return
        const cfg={format:'png',captureBeyondViewport:full}
        if(full)cfg.clip={x:0,y:0,scale:1,...await script('({width:innerWidth,height:document.documentElement.scrollHeight})')}
        const {data}=await call('Page.captureScreenshot',cfg)
        await writeFile(join(dest,'Tenon-'+name+'.png'),Buffer.from(data,'base64'))
    }
    for(const english of [false,true]){
        const suffix=english?'-English':''
        await resize(1440,900)
        await visit(english?'en.html':'')
        assert.equal(await script('document.querySelectorAll(".tile").length'),routes.length)
        assert.equal(await script('document.documentElement.lang'),english?'en':'zh-CN')
        const downloads=await script('[...document.querySelectorAll(".take-game[download]")].filter(a=>!a.closest("#lantern")).map(a=>[a.pathname,a.ariaLabel,a.innerText])')
        assert.equal(downloads.length,exhibits.length+2)
        assert.equal(await script('document.querySelector("#take-all").pathname'),'/downloads/Tenon-Arcade-Offline.zip')
        assert.equal(new Set(downloads.map(a=>a[0])).size,downloads.length)
        for(const [url,label,text] of downloads){
            assert.match(url,/^\/downloads\/Tenon-[A-Za-z0-9-]+-Offline\.zip$/)
            assert.match(label,/ZIP/)
            assert.match(text,/\d+\.\d MiB/)
        }
        const games=await script('[...document.querySelectorAll("main a[href^=\'/play/\']")].map(a=>a.pathname)')
        assert.deepEqual([...new Set(games)].sort(),['/play/',...routes,'/play/lantern/'].sort())
        const example='/downloads/Tenon-NightQuay-Project.zip'
        const project=await script('[...document.querySelectorAll("#lantern a[download]")].map(a=>a.pathname)')
        assert.deepEqual(project,['/downloads/Tenon-NightQuay-Offline.zip',example,example+'.sha256'])
        const play=await script('[...document.querySelectorAll("#lantern a:not([download])")].map(a=>a.getAttribute("href"))')
        assert.deepEqual(play,[...Array(2).fill('/play/lantern/?lang='+(english?'en':'zh')),
            '/editor/?template=lantern'+(english?'&lang=en':'')])
        const links=await script('[...document.querySelectorAll(".exhibit")].map(card=>[card.querySelector(".tile").pathname,card.querySelector(".edit-game").search])')
        assert.deepEqual(links.map(([route])=>route).sort(),routes)
        for(const [route,search] of links)assert.equal(search,'?template='+route.split('/')[2]+(english?'&lang=en':''))
        await script('Array.from(document.images).forEach(i=>i.loading="eager")')
        await until('Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)')
        await capture('Arcade'+suffix,true)
        for(const width of [1024,821,720,390,320]){
            await resize(width,844)
            assert(await script('[...document.querySelectorAll(".take-game")].every(a=>a.clientHeight>=30&&a.scrollWidth<=a.clientWidth+1)'))
            if(width===390)await capture('Arcade'+suffix+'-Mobile')
        }
        await resize(1250,730)
        await script('document.querySelector(".sample-jump").click()')
        await until('location.hash==="#lantern" && document.querySelector("#lantern h2").getBoundingClientRect().top<innerHeight')
        await capture('NightQuay'+suffix)
        if(mode==='games')continue
        await resize(1440,900)
        await visit(english?'setup-en.html':'setup.html')
        await until('document.querySelector(".screen img")?.naturalWidth>0')
        assert.equal(await script('document.querySelectorAll("a[download]").length'),4)
        const screens=await script(`[...document.querySelectorAll('.screen img')].map(image=>({
            loaded:image.naturalWidth>0,bytes:performance.getEntriesByName(image.src)[0]?.encodedBodySize||0
        }))`)
        assert(screens[0].loaded&&screens.slice(1).every(i=>!i.loaded&&!i.bytes))
        console.log('Initial installer screenshot',english?'en':'zh',screens[0].bytes,'bytes')
        await capture('Download'+suffix,true)
        const views=await script('[...document.querySelectorAll(".screens input")].map(el=>el.id)')
        if(mode==='setup')assert.deepEqual(views,['setup-view','windows-view','folders-view','bid-view','titles-view','library-view','projects-view'])
        await script('document.querySelector("#setup-view").focus()')
        for(const type of ['keyDown','keyUp']){
            await call('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39})
        }
        await until('document.querySelector(".screens :checked").id==='+JSON.stringify(views[1]))
        assert(await script('[...document.querySelectorAll(".screens a")].every(a=>a.href===a.querySelector("img").src)'))
        for(const key of ['windows','folders','bid','titles','library']){
            if(!views.includes(key+'-view'))continue
            await script('document.querySelector("label[for='+key+'-view]").click()')
            await until('document.querySelector("#'+key+'-view+label+a img").clientWidth>0')
            assert.equal(await script('[...document.querySelectorAll(".screen")].filter(el=>el.clientWidth>0).length'),1)
            await until('document.querySelector("#'+key+'-view+label+a img").naturalWidth>0')
            await capture('Download-'+key[0].toUpperCase()+key.slice(1)+suffix,true)
        }
        await script('document.querySelector("label[for=projects-view]").click()')
        await until('[...document.querySelectorAll(".screen img")].some(i=>i.clientWidth>0&&i.naturalWidth>=1366)')
        await until('[...document.querySelectorAll(".screen img")].every(el=>el.naturalWidth>0)')
        await capture('Download-Projects'+suffix,true)
        await script('document.querySelector("label[for=setup-view]").click()')
        await resize(390,844)
        await capture('Download'+suffix+'-Mobile',true)
        await resize(320,760)
    }
    if(mode!=='games'&&mode!=='setup'){
        await resize(1440,900)
        await visit('gallery.html')
        assert(await script('document.querySelectorAll("video").length>=1'))
        await visit('editor/')
        await until('document.body?.dataset.ready==="true"',90)
        assert.equal(await script('crossOriginIsolated'),true)
        await capture('Online-Editor')
    }
    assert.deepEqual(errors,[])
    console.log('Portal passed',base)
})
