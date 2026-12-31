import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

const [url,platform,images,mode]=process.argv.slice(2)
const fixture=platform==='fixture',project=fixture?'meridian':'relay'
await browser(false,async({call,script,errors})=>{
    const until=async (expression,ms=13000)=>{
        const deadline=Date.now()+ms
        while(Date.now()<deadline){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(90)
        }
        throw Error('Timeout '+expression+' '+await script('document.body.innerText'))
    }
    const click=id=>script('el("'+id+'").click()')
    const input=(key,value)=>script('el("'+key+'").value="'+value+'";el("'+key+'").dispatchEvent(new Event("change"))')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    async function shot(name){
        await wait(150)
        assert(await script('document.documentElement.scrollWidth===document.documentElement.clientWidth'))
        assert(await script('el("benchDialog").scrollWidth<=el("benchDialog").clientWidth'))
        if(!images)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,'bench-'+platform+'-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const ready='el("benchDialog").open&&!el("benchAction").disabled&&!el("benchClose").disabled'
    async function open(){
        await click('benchmark')
        await until(ready)
    }
    async function save(name){
        await click('benchSave')
        await until('!!window.report')
        const data=await script('JSON.parse(window.report)')
        assert.equal(data.format,'tenon.benchmark.v1')
        assert.equal(data.native.frames,40)
        assert.equal(data.native.generated,0)
        assert.equal(data.native.intervalsUs.length,40)
        assert.equal(data.native.durationUs,data.native.intervalsUs.reduce((a,b)=>a+b))
        assert.equal(data.settings.game,project)
        if(images)await writeFile(join(images,'bench-'+platform+'-'+name+'.json'),JSON.stringify(data,null,2))
        await script('window.report=""')
        return data
    }
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await resize(1180,840)
    await call('Page.navigate',{url})
    await until('document.querySelectorAll("#list button").length===13')
    await script('window.el=id=>document.getElementById(id)')
    await script('document.querySelector("[data-game='+project+']").click()')
    await script(`const create=URL.createObjectURL.bind(URL)
        URL.createObjectURL=blob=>{
            blob.text().then(text=>window.report=text)
            return create(blob)
        }
        HTMLAnchorElement.prototype.click=function(){window.downloadName=this.download}`)
    await until('[...document.images].every(i=>i.complete&&i.naturalWidth>0)')
    await open()
    assert(await script('el("benchMode").disabled&&!el("benchHeight").disabled'))
    await shot('start')
    await input('benchHeight','720')
    await click('benchAction')
    await until('el("benchPhase").dataset.phase==="native"')
    await click('benchAction')
    await until('el("benchPhase").dataset.phase==="stopped"')
    assert(await script('el("benchSave").hidden'))
    await input('benchHeight','270')
    await click('benchAction')
    await until('el("benchPhase").dataset.phase==="done"',fixture?12000:192000)
    const native=await save('native')
    assert.match(await script('window.downloadName'),/270p-\d+\.json$/)
    if(fixture){
        assert.equal(native.native.fps,50)
        await input('benchHeight','960x600')
        await click('benchAction')
        await until('el("benchPhase").dataset.phase==="done"',12000)
        const tall=await save('tall')
        assert.deepEqual([tall.settings.width,tall.settings.height],[960,600])
        assert.equal(tall.native.minWidth,960)
        assert.match(await script('window.downloadName'),/960x600-\d+\.json$/)
    }
    await shot('native')
    await click('benchClose')
    if(mode!=='native'){
        await click('device')
        const size=fixture?'2560x1080':'540'
        await input('device-height',size)
        await input('device-mode','balanced')
        await input('device-rays','true')
        await input('device-frames','2x')
        assert(await script('!el("deviceWindow").checked&&!el("deviceWindow").disabled'))
        if(fixture){
            await input('device-reflex','off')
            await click('deviceWindow')
            await click('deviceCheck')
            await until('!el("deviceCheck").disabled',30000)
            assert.match(await script('el("deviceData").innerText'),/3 实渲 · 2 插帧/)
            assert.match(await script('el("deviceText").innerText'),/未执行 NVIDIA 推理/)
            assert(await script('!el("deviceApply").disabled'))
            await click('deviceWindow')
            assert(await script('el("deviceApply").disabled'))
        }
        await input('device-reflex','boost')
        assert(await script('el("deviceWindow").disabled&&el("deviceWindow").checked'))
        assert.match(await script('el("deviceText").innerText'),/三帧/)
        await click('deviceCheck')
        if(!fixture){
            await until('el("deviceState").innerText.includes("Reflex 窗口检查未通过")',30000)
            assert(await script('el("deviceApply").disabled'))
            await shot('reflex-unavailable')
            await input('device-reflex','auto')
            assert(await script('!el("deviceWindow").checked&&!el("deviceWindow").disabled'))
            await click('deviceWindow')
            await click('deviceCheck')
        }
        await until('!el("deviceApply").disabled',30000)
        assert.match(await script('el("deviceState").innerText'),/测试适配器 · 渲染接口通过/)
        assert.match(await script('el("deviceData").innerText'),/3 实渲 · 2 插帧/)
        if(fixture)assert.match(await script('el("deviceData").innerText'),/BOOST · 扩展版本 2/)
        await shot('window')
        await click('deviceApply')
        await until('!el("deviceDialog").open')
        await open()
        await input('benchMode','compare')
        assert(await script('el("benchHeight").disabled'))
        assert.equal(await script('el("benchHeight").value'),size)
        await click('benchAction')
        await until('el("benchPhase").dataset.phase==="done"',fixture?12000:374000)
        const pair=await save('compare')
        assert(pair.device.test)
        assert.equal(pair.device.frames,40)
        assert(pair.device.generated>=0&&pair.device.generated<=40)
        if(fixture){
            assert.deepEqual([pair.settings.width,pair.settings.height],[2560,1080])
            assert.equal(pair.settings.device.width,pair.settings.width)
            assert.equal(pair.native.minWidth,2560)
            assert.equal(pair.device.maxWidth,1280)
            assert.equal(pair.settings.device.reflex,'boost')
            assert.equal(pair.device.timing.reflex,'boost')
            assert.equal(pair.device.fps,100)
            assert.equal(pair.device.submitted,200)
            assert.equal(pair.device.generated,40)
            assert.equal(pair.device.timing.inputToGpu.samples,40)
            assert.equal(pair.device.timing.inputToGpu.p95Ms,13.4)
            assert.equal(pair.device.timing.display.samples,80)
            assert.equal(pair.device.timing.display.medianMs,5)
            assert.equal(pair.native.timing,undefined)
            assert.match(await script('el("benchResults").innerText'),/输入采样到 GPU 完成/)
            assert.match(await script('el("benchResults").innerText'),/相邻显示间隔/)
        }
        assert.match(await script('el("benchHardware").innerText'),/无 DLSS 推理/)
        assert.equal(await script('document.querySelectorAll(".bench-pass").length'),2)
        await shot('comparison')
        await click('benchClose')
    }
    await input('language','en')
    await open()
    assert(!await script('el("benchSave").hidden'))
    await shot('english')
    for(const width of [390,320]){
        await resize(width,844)
        await shot('mobile-'+width)
    }
    await click('benchClose')
    await click('close')
    assert.deepEqual(errors,[])
    console.log('Benchmark, cancellation, JSON and responsive layout verified on',platform)
})
