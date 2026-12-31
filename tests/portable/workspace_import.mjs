/** Check selection, drag and drop, a rejected ZIP and both steps of a local workspace import. */
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

const [base,file,bad]=process.argv.slice(2)
const shots=process.env.TENON_EDITOR_SHOTS
if(shots)await mkdir(shots,{recursive:true})
await browser(false,async({call,script,errors})=>{
    for(const domain of ['Page','Runtime','Log','DOM'])await call(domain+'.enable')
    const until=async test=>{
        for(let i=0;i<320;i++){
            assert.deepEqual(errors,[])
            try{if(await script(test))return}catch{}
            await wait(50)
        }
        throw Error(test+' '+(await script('document.body.innerText')).slice(-450))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const click=id=>script("document.getElementById('"+id+"').click()")
    const input=(id,value,event='input')=>script("(()=>{const field=document.getElementById('"+id+"');field.value="+
        JSON.stringify(value)+";field.dispatchEvent(new Event('"+event+"'))})()")
    const screenshot=async name=>{
        await wait(100)
        assert(await script("document.documentElement.scrollWidth<=innerWidth&&"+
            "[...document.querySelectorAll('dialog[open]')].every(e=>e.scrollWidth<=e.clientWidth&&"+
            "e.getBoundingClientRect().bottom<=innerHeight)"))
        if(shots){
            const {data}=await call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(shots,'Tenon-Import-'+name+'.png'),Buffer.from(data,'base64'))
        }
    }
    const pick=async path=>{
        const {root}=await call('DOM.getDocument')
        const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'#archive'})
        await call('DOM.setFileInputFiles',{nodeId,files:[path]})
        await until('!!document.querySelector("#import-dialog[open]")')
    }
    const ready='!document.querySelector("#import-submit").disabled'
    const saved='document.querySelector("#import-dialog").classList.contains("saved")'
    await resize(1440,900)
    await navigate(call,()=>call('Page.navigate',{url:base}))
    await until('document.querySelectorAll(".cover img").length===16')
    await pick(bad)
    await until('!document.querySelector("#import-error").hidden')
    assert.equal(await script(ready),false)
    await click('import-cancel')
    await until('!document.querySelector("#import-dialog[open]")')
    await pick(file)
    await until(ready)
    assert.equal(await script('document.querySelector("#import-name").value'),'Gallery')
    assert.match(await script('document.querySelector("#archive-size").textContent'),/Bid 脚本/)
    await script("window.copyFile=document.querySelector('#archive').files[0]")
    await screenshot('zh')
    await click('import-submit')
    await until(saved)
    assert.equal(await script('location.href'),base)
    await screenshot('done')
    await click('import-cancel')
    await input('language','en','change')
    await input('search','Gallery')
    await until('document.querySelector("#projects strong")?.textContent==="Gallery"')
    await resize(390,844)
    await script("(()=>{const t=new DataTransfer();t.items.add(window.copyFile);"+
        "window.dispatchEvent(new DragEvent('drop',{dataTransfer:t}))})()")
    await until(ready)
    assert.equal(await script('document.querySelector("#import-name").value'),'Gallery 2')
    await input('import-name','gallery')
    await until('document.getElementById("import-error").textContent.includes("already exists")')
    assert.equal(await script(ready),false)
    await input('import-name','琥珀庭 02')
    await until(ready)
    await screenshot('en-mobile')
    await resize(320,600)
    await screenshot('en-320')
    await resize(1366,768)
    await screenshot('en')
    await click('import-submit')
    await until(saved)
    await click('import-submit')
    await until('location.pathname==="/editor/"&&document.body?.dataset.ready==="true"')
    assert.equal(await script('document.documentElement.lang'),'en')
    console.log('Selected and dropped ZIP, cancel, no overwrite, mobile, English and Chinese project import OK')
})
