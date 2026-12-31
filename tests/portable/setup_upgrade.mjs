/** Exercise the installer in a disposable prior release. Never approve a change without an explicit fixture flag. */
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {installedPath} from './setup_picker.mjs'
import {browser} from './chrome.mjs'

const [url,path,images,mode]=process.argv.slice(2)
assert.equal(mode,'--fixture')
const read=()=>readFile(join(path,'.tenon-install.json'),'utf8')
const receipt=await read()
const previous=JSON.parse(receipt)
const selection=doc=>new Set(doc.files.map(f=>f.group))
if(images)await mkdir(images,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const until=async expr=>{
        for(let k=0;k<1200;k++){
            assert.deepEqual(errors,[])
            if(await script(expr))return
            await wait(50)
        }
        throw Error('Waiting for '+expr+'\n'+await script('document.body.innerText'))
    }
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const input=(id,value,event)=>script('((el)=>{el.value='+JSON.stringify(value)+';el.dispatchEvent('+
        'new Event("'+event+'"))})(document.getElementById('+JSON.stringify(id)+'))')
    const shot=async name=>{
        if(!images)return
        await wait(200)
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,'setup-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await resize(1180,800)
    await call('Page.navigate',{url})
    await until('!!document.getElementById("games")')
    await input('path',path,'input')
    await until('!document.getElementById("install").disabled&&document.querySelector("#install span").innerText==="检查更新"')
    await installedPath({path,click,until,script,shot},/发现旧版安装/,'previous')
    for(const key of ['editor','bid','engine','games']){
        assert.deepEqual(await script('((el)=>[el.checked,el.disabled])(document.getElementById("'+key+'"))'),
            [selection(previous).has(key),true])
    }
    await shot('upgrade-check')
    await click('#install')
    await until('document.querySelector("#status h1").innerText==="确认升级"')
    assert.equal(await read(),receipt)
    assert.equal(await script('document.querySelectorAll("#upgrade dd").length'),5)
    await shot('upgrade')
    await input('language','en','change')
    await until('document.querySelector("#status .actions .primary").innerText==="Back up and update"')
    await shot('upgrade-en')
    await resize(390,844)
    await until('document.body.scrollWidth<=innerWidth')
    await shot('upgrade-mobile')
    await resize(1180,800)
    await input('language','zh','change')
    await click('#status .actions .primary')
    await until('document.querySelector("#status h1").innerText==="升级完成"')
    const result=JSON.parse(await read())
    assert.deepEqual(selection(result),selection(previous))
    assert.notEqual(receipt,JSON.stringify(result))
    assert.match(await script('document.querySelector("#detail").innerText'),/Tenon-Recovery-/)
    await shot('upgraded')
    await click('#status .actions button')
    await until('!document.getElementById("install").disabled&&document.querySelector("#install span").innerText==="校验文件"')
    await click('#close')
    console.log('Approved update',previous.files.length,'to',result.files.length,'verified files')
})
