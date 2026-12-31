import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'

/** Reopen a real installer with the installed private SDK visible. No second copy is needed. */
const [url,target,shots]=process.argv.slice(2)
await browser(false,async({script,call,errors})=>{
    async function until(condition){
        for(let i=0;i<300;i++){
            assert.deepEqual(errors,[])
            if(await script(condition))return
            await wait(60)
        }
        throw Error(await script('document.body.innerText'))
    }
    const shot=async name=>{
        await wait(160)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'setup-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const click=id=>script('document.getElementById('+JSON.stringify(id)+').click()')
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await call('Page.enable')
    await call('Runtime.enable')
    await size(1180,800)
    await call('Page.navigate',{url})
    await until('document.getElementById("bid")&&!document.getElementById("install").disabled')
    const change=(id,value,event='change')=>script('((el)=>{el.value='+JSON.stringify(value)+
        ';el.dispatchEvent(new Event("'+event+'"))})(document.getElementById("'+id+'"))')
    const ready=()=>until('!document.querySelector("#install").disabled&&document.querySelector("#engine").checked')
    await change('path','/opt/Tenon','input')
    await until('document.querySelector(".emblem").naturalWidth===1024')
    for(const language of ['zh','en']){
        await change('language',language)
        await ready()
        assert(!await script('document.querySelector("#bid").checked'))
        assert(await script('document.querySelector("#auto").hidden'))
        await shot('bid-'+language)
        await click('install-titles')
        await until('document.querySelector(".titles-modal[open]")')
        await script('document.querySelector(".titles-none").click()')
        for(const name of ['meridian','lantern'])await script('document.querySelector(".title-choice [value='+name+']").click()')
        assert.equal(await script('document.querySelectorAll(".title-choice input:checked").length'),2)
        await shot('titles-'+language)
        await script('document.querySelector(".titles-cancel").click()')
        await until('!document.querySelector(".titles-modal")')
    }
    await change('language','zh')
    const path=join(target,'Tenon')
    await script('((el)=>{el.value='+JSON.stringify(path)+';el.dispatchEvent(new Event("input"))})(document.getElementById("path"))')
    await until('!document.querySelector("#install").disabled&&document.querySelector("#engine").checked')
    assert(!await script('document.getElementById("bid").checked'))
    await shot('detected')
    await click('runtime-details')
    await click('runtime-detect')
    await until('!document.getElementById("runtime-detect").disabled')
    const report=await script('document.querySelector("#runtime-report").innerText')
    assert.match(report,/绑定生成测试通过/)
    assert.match(report,/绑定及标准库类型检查通过/)
    assert.match(report,/bid-bind/)
    assert.match(report,/0\.5\.0/)
    await shot('bindings')
    await size(390,844)
    assert(await script('document.querySelector("#runtime-panel").scrollWidth<=390'))
    await shot('bindings-mobile')
    await click('runtime-close')
    await until('!document.querySelector("#install").disabled')
    assert(!await script('document.getElementById("bid").checked'))
    assert.equal(await script('document.getElementById("path").value'),path)
    await click('close')
    await until('document.getElementById("close").disabled')
})
console.log('Existing SDK, generated bindings and type checking verified in setup')
