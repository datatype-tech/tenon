/** Drive real fixed-step replays and inspect the displayed frames and downloaded ZIPs. */
import {browser,navigate} from './chrome.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'

const [url,platform,output,mode]=process.argv.slice(2)
const root=resolve(output),device=mode==='device'
await mkdir(root,{recursive:true})
await browser(false,async({call,script,errors,newPage})=>{
    const click=id=>script('el("'+id+'").click()')
    const change=(id,value)=>script('el("'+id+'").value="'+value+'";el("'+id+'").dispatchEvent(new Event("change"))')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    async function until(test,seconds=30){
        const end=Date.now()+seconds*1000
        while(Date.now()<end){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(100)
        }
        throw Error(test+'\n'+(await script('document.body.innerText')).slice(-1050))
    }
    async function shot(label){
        await wait(120)
        const overflow=await script('el("takeDialog").scrollWidth-el("takeDialog").clientWidth')
        assert(overflow<=1,'Overflow '+overflow)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(root,'Tenon-Capture-'+platform+'-'+label+'.png'),Buffer.from(data,'base64'))
    }
    async function download(pass,id){
        await click(pass==='native'?'takeNative':pass==='reference'?'takeBase':'takeDevice')
        const path=join(root,'Tenon-lantern-'+id+'-'+pass+'-frames.zip')
        for(let i=0;i<100;i++){
            const bytes=await readFile(path).catch(()=>null)
            if(bytes){
                assert.equal(bytes.readUInt32LE(),0x04034b50)
                assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50)
                assert.equal(bytes.readUInt16LE(bytes.length-12),pass==='native'?17:32)
                return
            }
            await wait(100)
        }
        throw Error('Missing '+path)
    }
    /** Inspect the exact recorded pair via the link in the library, using its own local origin. */
    async function sequence(paired=false){
        const link=new URL(await script('el("takeReview").href'))
        assert.equal(link.origin,new URL(url).origin)
        assert.equal(link.searchParams.get('capture'),paired?'4':'3')
        assert.equal(link.searchParams.get('paired'),paired?'1':null)
        assert.equal(link.searchParams.get('lang'),'zh')
        const tab=await newPage(link.href)
        try{
            await tab.call('Emulation.setDeviceMetricsOverride',{width:1350,height:1010,deviceScaleFactor:1,mobile:false})
            for(let i=0;i<150;i++){
                assert.deepEqual(errors,[])
                if(await tab.script('document.querySelectorAll(".frame-thumb").length===31'))break
                await wait(100)
            }
            assert.equal(await tab.script('document.querySelectorAll(".frame-thumb").length'),31)
            assert.match(await tab.script('document.getElementById("modal").textContent'),/无 DLSS 推理/)
            assert(await tab.script('!!document.querySelector(".native-picture.compare")'))
            await tab.script('document.querySelector(".frame-batch").open=true;document.querySelector(".frame-measure").click()')
            for(let i=0;i<150&&await tab.script('document.querySelector(".frame-save-scores").disabled');i++)await wait(100)
            assert.match(await tab.script('document.querySelector(".frame-progress").textContent'),paired?/31.+0/:/16.+15/)
            assert.equal(await tab.script('document.querySelector(".frame-alignment").disabled'),paired)
            if(paired){
                assert.match(await tab.script('document.querySelector(".frame-batch").textContent'),/游戏时钟 · 60 Hz/)
                assert(await tab.script('document.querySelector(".frame-swap").hidden'))
            }
            await tab.script('document.querySelector(".frame-progress").scrollIntoView({block:"center"})')
            const {data}=await tab.call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(root,'Tenon-Sequence-'+platform+(paired?'-paired':'')+'.png'),Buffer.from(data,'base64'))
        }finally{
            await tab.close()
        }
    }
    const pixels=()=>script('Array.from(new Set(el("takeCanvas").getContext("2d").getImageData(0,0,480,270).data)).length')
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root})
    await resize(1320,990)
    await navigate(call,()=>call('Page.navigate',{url}))
    await until('document.querySelectorAll("#list button").length===13')
    await script('window.el=id=>document.getElementById(id)')
    await script('document.querySelector("[data-game=lantern]").click()')
    await click('capture')
    await until('el("takeDialog").open&&!el("takeRun").disabled')
    assert(!await script('Array.from(el("takeSize").options).some(b=>b.value==="2160")'))
    await change('takeMode','software')
    await change('takeSize','1080')
    await click('takeRun')
    await until('el("takeRun").innerText==="停止录制"&&!el("takeRun").disabled')
    assert(await script('el("takeClose").disabled'))
    await click('takeRun')
    await until('el("takeRun").innerText==="开始录制"&&!el("takeRun").disabled')
    assert(await script('el("takeView").hidden'))
    await change('takeSize','270')
    await script(`window.interrupted=false
        const originalFetch=window.fetch
        window.fetch=(url,...rest)=>{
            if(url==='api/capture-status'&&!window.interrupted){
                window.interrupted=true
                window.fetch=originalFetch
                return Promise.reject(new Error('transient read failure'))
            }
            return originalFetch(url,...rest)
        }`)
    await click('takeRun')
    await until('!el("takeView").hidden&&!el("takeRun").disabled',120)
    assert(await script('window.interrupted'))
    assert.equal(await script('el("takeIndex").max'),"15")
    assert.equal(await script('el("takeCanvas").width'),480)
    assert(await pixels()>40)
    await download('native',2)
    await shot('software')
    await click('takeClose')
    if(device){
        await click('device')
        await change('device-height','540')
        await change('device-rays','true')
        await change('device-frames','2x')
        await click('deviceCheck')
        await until('!el("deviceApply").disabled',80)
        await click('deviceApply')
        await click('capture')
        await until('!el("takeView").hidden&&!el("takeRun").disabled')
        assert.equal(await script('el("takeMode").value'),'compare')
        await click('takeRun')
        await until('el("takeLayer").value==="wipe"&&!el("takeView").hidden&&!el("takeRun").disabled',280)
        assert.match(await script('el("takeState").innerText'),/无 DLSS 推理/)
        await shot('split')
        await sequence()
        await download('native',3)
        await download('device',3)
        await change('takeLayer','device')
        assert.equal(await script('el("takeIndex").max'),"30")
        await click('takeLeft')
        assert.match(await script('el("takeLabel").innerText'),/插帧 1\/1/)
        await shot('generated')
        await change('takeLayer','diff')
        assert.match(await script('el("takeNote").innerText'),/RGB/)
        assert(await pixels()>5)
        await shot('diff')
        await change('takeLayer','wipe')
        assert.equal(await script('el("takeIndex").max'),"15")
        await script('el("takeSplit").value=25;el("takeSplit").dispatchEvent(new Event("input"))')
        assert.equal(await script('el("takeCanvas").getContext("2d").getImageData(240,0,1,1).data[0]'),251)
        assert(!await script('el("takePair").hidden||el("takeDense").checked'))
        await click('takeDense')
        await click('takeRun')
        await until('!el("takeView").hidden&&!el("takeRun").disabled&&!el("takeBase").hidden',300)
        assert.equal(await script('el("takeIndex").max'),"30")
        assert.match(await script('el("takeState").textContent'),/已核对补拍基准/)
        await download('native',4)
        await download('device',4)
        await download('reference',4)
        await click('takeLeft')
        assert.match(await script('el("takeLabel").innerText'),/插帧 1\/1/)
        assert.match(await script('el("takeNote").innerText'),/示例步 93/)
        assert(!await script('el("takeCurtain").hidden'))
        await shot('paired')
        await sequence(true)
        await click('takeClose')
    }
    await change('language','en')
    await click('capture')
    await until('!el("takeView").hidden&&!el("takeRun").disabled')
    await click('takeLeft')
    assert.equal(await script('el("takeIndex").value'),device?"29":"14")
    await shot('english')
    for(const width of [390,320]){
        await resize(width,814)
        await shot('mobile-'+width)
    }
    await click('takeClose')
    await click('close')
    assert.deepEqual(errors,[])
    console.log(platform,mode,'Cancellation, frames, downloads, replay and bilingual layouts OK')
})
