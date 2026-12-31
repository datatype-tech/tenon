import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {browser} from './chrome.mjs'

/** Exercise both an explicit selection and an explicit opt-out in a real desktop export. */
const url=process.argv[2]
await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1})
    async function until(test,seconds=25){
        const deadline=Date.now()+seconds*1000
        while(Date.now()<deadline){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(80)
        }
        throw Error(test+'\n'+(await script('document.body.innerText')).slice(-750))
    }
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    async function shot(key){
        if(!process.env.TENON_EDITOR_SHOTS)return
        await wait(140)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'export-'+key+'.png'),Buffer.from(data,'base64'))
    }
    await size(1490,910)
    await call('Page.navigate',{url})
    await until('document.body?.dataset.ready==="true"')
    await script('import("./core.js").then(m=>{window.app=m.state})')
    for(const withAdapter of [true,false]){
        await click('#export')
        await script('[...document.querySelectorAll("#popup button")].find(b=>b.innerText.includes("桌面导出")).click()')
        await until('document.querySelector("#modal.adapter-export[open]")')
        assert(await script('document.querySelector("[data-adapter=desktop]:enabled")?.checked===false'))
        if(withAdapter){
            await click('[data-adapter=desktop]')
            assert(await script('document.querySelector("[data-adapter=notice]").checked'))
            await shot('desktop')
            const select=key=>script('((e)=>{e.value="'+key+'";e.dispatchEvent(new Event("change"))})'+
                '(document.querySelector(".adapter-export select"))')
            await select('all')
            assert(await script('!document.querySelector("[data-adapter=notice]").checked'))
            await click('[data-adapter=linux]')
            await size(430,810)
            await wait(150)
            assert(await script('document.querySelector(".adapter-body").scrollWidth<=document.querySelector(".adapter-body").clientWidth'))
            await shot('mobile')
            await size(1490,910)
            await select('linux')
            await click('[title="重新检查适配器"]')
            await until('!document.querySelector("#modal [data-answer=build]").disabled')
            assert(await script('document.querySelector("[data-adapter=desktop]").checked'))
        }
        await click('#modal [data-answer=build]')
        await until('!!document.querySelector("#modal[open] [data-answer=ok]")||app.job?.state==="error"',300)
        assert.equal(await script('app.job.state'),'done',await script('app.job.log?.slice(-1200)'))
        const text=await script('document.querySelector("#modal").innerText')
        assert(text.includes(withAdapter?'DLSS · Linux x64':'未附带 DLSS 适配器'),text)
        await click('#modal [data-answer=ok]')
    }
})
