import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'

const url=process.argv[2]
await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1})
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function until(condition){
        for(let i=0;i<500;i++){
            assert.deepEqual(errors,[])
            if(await script(condition))return
            await wait(80)
        }
        throw Error('Timeout '+condition+'\n'+(await script('document.body.innerText')).slice(-980))
    }
    await size(1280,780)
    await call('Page.navigate',{url})
    await until('document.body?.dataset.ready==="true"')
    await click('#export')
    await click('#popup [title^="创建差分更新"]')
    await until('document.querySelector(".patch-dialog[open]")')
    const selectors='[...document.querySelectorAll(".patch-form select")]'
    const [platform,base,revision]=await script(selectors+'.map(s=>s.value)')
    assert.equal(platform,'all')
    assert.notEqual(base,revision)
    assert.equal(await script(selectors+'[0].options.length'),4)
    await script(selectors+'[1].selectedIndex=0')
    await script(selectors+'[1].onchange()')
    assert.equal(await script(selectors+'[2].value'),base)
    assert(await script('document.querySelector(".patch-form .error").innerText.includes("更早")'))
    await script(selectors+'[1].selectedIndex=1')
    await script(selectors+'[1].onchange()')
    await click('#modal [data-answer="make"]')
    await until('document.querySelector("#modal[open] .patch-hash")')
    assert.match(await script('document.querySelector(".patch-hash").innerText'),/^[a-f0-9]{64}$/)
    assert(await script('document.querySelector("#modal a[download$=\'.tnp\']").href.includes("/files/")'))
    assert(await script('document.querySelector("#modal").innerText.includes("重建验证通过")'))
    if(process.env.TENON_EDITOR_SHOTS){
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'release-patch.png'),Buffer.from(data,'base64'))
    }
    await size(375,720)
    await wait(300)
    assert(await script('document.getElementById("modal").scrollWidth<=innerWidth'))
})
