import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser} from './chrome.mjs'

/** Run the installed Flux Core client with the Vulkan recorder on either desktop platform.
 * The recorder verifies the engine-facing calls without running a vendor model.
 */
const [url,platform,images]=process.argv.slice(2)
await browser(false,async({call,script,errors})=>{
    const until=async expression=>{
        const deadline=Date.now()+(process.argv.includes('--scan')?115000:process.argv.includes('--formats')?75000:35000)
        while(Date.now()<deadline){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(100)
        }
        throw Error(expression+' '+await script('document.body.innerText'))
    }
    const click=id=>script(`el("${id}").click()`)
    const input=(id,value)=>script(`el("${id}").value="${value}";el("${id}").dispatchEvent(new Event('change'))`)
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    async function shot(name){
        await wait(200)
        assert(await script('el("deviceDialog").scrollWidth<=el("deviceDialog").clientWidth'))
        assert(await script('document.documentElement.scrollWidth===document.documentElement.clientWidth'))
        if(images){
            const {data}=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(images,'check-'+platform+'-'+name+'.png'),Buffer.from(data,'base64'))
        }
    }
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await resize(1270,986)
    await call('Page.navigate',{url})
    await script('window.el=id=>document.getElementById(id)')
    await until('el("device")&&!el("device").hidden&&el("list").children.length===13')
    await click('device')
    await until('el("deviceDialog").open')
    assert.match(await script('el("deviceGame").innerText'),/熔核/)
    await input('device-height','540')
    await click('deviceWindow')
    async function verify(label,dimensions,extra,output='960 × 540'){
        assert(await script('el("deviceApply").disabled&&el("deviceWindow").checked'))
        await click('deviceCheck')
        await until('!el("deviceCheck").disabled')
        const title=await script('el("deviceState").innerText')
        const results=await script('el("deviceReport").innerText')
        console.log(label,results.replaceAll('\n',' '))
        assert.equal(title,'测试适配器 · 渲染接口通过',results)
        assert.match(results,/未执行 NVIDIA 推理/)
        assert.match(results,new RegExp(dimensions+' → '+output))
        assert.match(results,new RegExp('3 实渲 · '+extra+' 插帧'))
        assert(await script('!el("deviceApply").disabled'))
        await shot(label)
    }
    if(process.argv.includes('--formats')){
        await input('device-height','960x600')
        await verify('tall','480 × 300',0,'960 × 600')
        await input('device-height','1680x720')
        await verify('wide','840 × 360',0,'1680 × 720')
        await input('device-height','720')
        assert(await script('el("deviceApply").disabled'))
        await input('device-height','540')
    }
    await verify('quality','480 × 270',0)
    await input('device-mode','dlaa')
    await input('device-model','J')
    await verify('dlaa','960 × 540',0)
    await input('device-mode','balanced')
    await input('device-rays','true')
    await input('device-model','E')
    await input('device-target','60')
    await input('device-frames','4x')
    await input('device-reflex','off')
    await verify('rr','480 × 270',6)
    await input('device-frames','auto')
    await input('device-refresh','144')
    await input('device-reflex','auto')
    await verify('auto','480 × 270','[0-9]+')
    if(process.argv.includes('--scan')){
        await click('deviceScan')
        await until('!el("deviceScan").disabled')
        assert.equal(await script('el("deviceProgress").textContent'),'4 项通过',
            await script('el("deviceChoices").innerText+" · "+el("deviceReport").innerText'))
        assert(await script('el("deviceWindow").checked&&!el("deviceApply").disabled'))
        assert.match(await script('el("deviceData").innerText'),/480 × 270/)
        await resize(1280,1080)
        await shot('scan')
        for(const i of [0,1,2,3]){
            await script('el("deviceChoices").children['+i+'].click()')
            assert.equal(await script('el("device-rays").value'),String(i>=2))
            assert.equal(await script('el("device-model").value'),i>=2?'E':'default')
            assert.equal(await script('el("device-frames").value'),i%2?'auto':'off')
            assert.equal(await script('el("device-target").value'),'60')
            assert.match(await script('el("deviceState").innerText'),/测试适配器 · 渲染接口通过/)
            assert(await script('!el("deviceApply").disabled'))
        }
        await resize(320,800)
        await shot('scan-mobile')
        await resize(1270,986)
    }
    await click('deviceApply')
    await until('!el("deviceDialog").open')
    await input('language','en')
    await click('device')
    assert(await script('el("deviceWindow").checked&&!el("deviceApply").disabled'))
    assert.match(await script('el("deviceData").innerText'),/3 real · \d+ generated/)
    await shot('english')
    await resize(360,800)
    await script('el("deviceApply").scrollIntoView({block:"end"})')
    await shot('mobile')
    await click('deviceReset')
    await click('close')
    assert.deepEqual(errors,[])
})
