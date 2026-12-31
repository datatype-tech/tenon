import {join,resolve} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {browser} from './chrome.mjs'
import {softwareLayers} from './software_layers.mjs'

const [folder,shots]=process.argv.slice(2)
const games=JSON.parse(await readFile(new URL('../../tools/setup/installer/games.json',import.meta.url)))
const address=name=>pathToFileURL(resolve(folder,name)).href
await browser(false,async({call,script,errors})=>{
    for(const s of ['Page','Runtime','Log','Network'])await call(s+'.enable')
    await call('Network.setBlockedURLs',{urls:['http://*','https://*']})
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
    const until=async expression=>{
        for(let n=0;n<850;n++){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(80)
        }
        throw Error('Timed out on '+expression)
    }
    const resize=width=>call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false})
    const shot=async(name,full=false)=>{
        if(!shots)return
        const clip=full?(await call('Page.getLayoutMetrics')).cssContentSize:undefined
        const pic=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:full,
            clip:clip&&{...clip,scale:1}})
        await writeFile(join(shots,'offline-'+name+'.png'),Buffer.from(pic.data,'base64'))
    }
    /** Follow the actual links so percent-encoding, spaces and language survive file navigation. */
    for(const [lang,file] of [['zh','index.html'],['en','en.html']]){
        await resize(1440)
        if(lang==='zh')await call('Page.navigate',{url:address(file)})
        else await script('document.querySelector(".lang").click()')
        await until('location.href==='+JSON.stringify(address(file))+'&&document.readyState==="complete"')
        await script("Array.from(document.images,i=>i.loading='eager')")
        await until('[...document.images].every(i=>i.complete&&i.naturalWidth>0)')
        assert.equal(await script('document.documentElement.lang'),lang==='zh'?'zh-CN':'en')
        const hrefs=await script("Array.from(document.querySelectorAll('.actions .action,.tile'),a=>a.href)")
        assert.deepEqual(hrefs,games.map(g=>address('games/Tenon-'+g.cover+'.html')+'?lang='+lang))
        assert(await script("[...document.querySelectorAll('a')].every(a=>a.protocol==='file:')"))
        for(const width of [1440,960,390,320]){
            await resize(width)
            await script('document.fonts.ready.then(()=>true)')
            await wait(100)
            const layout=await script('[document.documentElement.scrollWidth,document.documentElement.clientWidth,innerWidth]')
            assert.equal(layout[0],layout[1],lang+' at '+width+' · '+layout.join('/'))
            if(width===1440||width===390)await shot(lang+'-'+width,true)
        }
        await resize(1000)
        const match=lang==='zh'?'Meridian':'Flux'
        const select='a[href*="Tenon-'+match+'.html"]'
        await script('document.querySelector('+JSON.stringify(select)+').click()')
        await until('location.pathname.endsWith("Tenon-'+match+'.html")&&!!document.querySelector("#tenon-game")')
        assert.equal(await script('location.search'),'?lang='+lang)
        await until('!!document.querySelector("#tenon-licenses")')
        const path=await script('location.href')
        await call('Page.navigate',{url:path+'&ticks=840&stride=120&width=384&height=216&rays=192&demo=1&renderer=software&fx=1'})
        await until('location.search.includes("demo=1")&&document.querySelector("#tenon-game")?.dataset.state==="complete"')
        const state=await script('({...document.querySelector("#tenon-game").dataset})')
        assert.equal(+state.ticks,840)
        assert.match(state.result,lang==='zh'?/3\/3 seals .*solved/:/9\/9 drones .*clock 711/)
        const pixels=await softwareLayers(script)
        assert(pixels[0][0]>20)
        assert.deepEqual(await script("performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name))"),[])
        await shot(lang+'-'+match)
        console.log(lang,state.result,pixels[0][0],'scene colors')
        await call('Page.navigate',{url:address(file)})
        await until('location.href==='+JSON.stringify(address(file))+'&&document.readyState==="complete"')
    }
    assert.deepEqual(errors,[])
})
