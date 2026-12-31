import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readFile,mkdir,readdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {installedPath} from './setup_picker.mjs'
import {browser} from './chrome.mjs'
import {uninstall} from './setup_uninstall.mjs'

/** The optional repair or component round trip runs only in a private test installation. */
const [url,path,images,mode]=process.argv.slice(2)
assert([undefined,'--repair','--add','--uninstall'].includes(mode))
const receipt=await readFile(join(path,'.tenon-install.json'),'utf8')
const files=JSON.parse(receipt).files
const groups=new Set(files.map(f=>f.group))
if(images)await mkdir(images,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const until=async expr=>{
        for(let k=0;k<600;k++){
            assert.deepEqual(errors,[])
            if(await script(expr))return
            await wait(50)
        }
        throw Error('Waiting for '+expr+'\n'+await script('document.body.innerText'))
    }
    const shot=async name=>{
        if(!images)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,'setup-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const click=selector=>script('document.querySelector('+JSON.stringify(selector)+').click()')
    const input=(sel,v,event='input')=>script('((el)=>{el.value='+JSON.stringify(v)+';el.dispatchEvent('+
        'new Event("'+event+'"))})(document.querySelector('+JSON.stringify(sel)+'))')
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
    await call('Page.navigate',{url})
    await until('document.getElementById("games")&&document.getElementById("language").value==="zh"')
    if(mode==='--add'){
        await click('#runtime-details')
        await until('document.querySelector("#runtime-panel[open]")')
        assert.match(await script('document.getElementById("runtime-report").innerText'),/glibc [0-9]+\.[0-9]+/)
        await shot('runtime-'+await script('document.getElementById("language").value'))
        await click('#runtime-close')
    }
    await input('#path',path)
    await until('!document.getElementById("install").disabled&&document.getElementById("install").innerText.includes("校验")')
    assert(await script('Array.from(document.querySelectorAll("#items input")).every(input=>input.disabled)'))
    for(const id of ['editor','engine','bid','games']){
        assert.equal(await script('document.getElementById("'+id+'").checked'),groups.has(id))
    }
    if(mode!=='--uninstall')await shot('check')
    await input('#language','en','change')
    await until('!document.getElementById("install").disabled&&document.getElementById("install").innerText.includes("Verify")')
    await installedPath({path,click,until,script,shot},/Check installation/,mode?null:'existing')
    await input('#path',path+'-another')
    await until('!document.querySelector("#games").disabled&&(!document.getElementById("install").disabled||'+
        'document.getElementById("error").innerText.includes("Free up another"))')
    if(await script('document.getElementById("install").disabled')){
        assert(await script('document.getElementById("error").innerText.includes("Includes 16.0 MiB")'))
    }
    if(mode==='--add'){
        await click('#runtime-details')
        await until('document.querySelector("#runtime-panel[open]")')
        assert.match(await script('document.getElementById("runtime-report").innerText'),/glibc [0-9]+\.[0-9]+/)
        await shot('runtime-'+await script('document.getElementById("language").value'))
        await click('#runtime-close')
    }
    await input('#path',path)
    await until('!document.getElementById("install").disabled&&document.querySelector("#games").disabled')
    await click('#install')
    if(mode==='--repair'){
        await until('document.querySelector(".actions .primary")?.textContent==="Repair files"')
        assert.match(await script('document.getElementById("detail").innerText'),/2 files are missing/)
        await input('#language','zh','change')
        await until('document.querySelector(".actions .primary")?.textContent==="修复文件"')
        await shot('repair')
        await click('#status .actions .primary')
        await until('document.querySelector("#status h1").textContent==="修复完成"')
        assert.match(await script('document.getElementById("detail").innerText'),/已修复 2 个文件[\s\S]+Tenon-Recovery-/)
        await shot('repaired')
    }else{
        await until('document.querySelector("#status h1").innerText==="Files verified"')
        await input('#language','zh','change')
        if(!mode)await shot('verified')
    }
    assert((await script('document.querySelector("#detail").textContent')).includes(String(files.length)))
    assert.equal(await script('document.querySelectorAll("#play button").length'),0)
    assert.equal(await readFile(join(path,'.tenon-install.json'),'utf8'),receipt)
    if(mode==='--uninstall')return uninstall({call,script,click,input,until,shot,path,receipt,files})
    if(mode==='--add'){
        assert.deepEqual([...groups],['editor'])
        await click('#status .actions .primary')
        await until('document.querySelector("#extra-panel[open]")')
        assert(await script('document.querySelector("#add-editor:checked:disabled")!==null'))
        assert(await script('document.querySelector("#add-bid:disabled")!==null'))
        assert(await script('document.getElementById("extra-confirm").disabled'))
        await click('#add-engine')
        assert(await script('document.getElementById("add-bid").checked'))
        await click('#add-bid')
        await click('#add-games')
        await click('#extra-cancel')
        assert.equal(await readFile(join(path,'.tenon-install.json'),'utf8'),receipt)
        await input('#language','en','change')
        await click('#status .actions .primary')
        await click('#add-engine')
        await click('#add-games')
        await call('Emulation.setDeviceMetricsOverride',{width:390,height:810,deviceScaleFactor:1,mobile:true})
        await wait(120)
        assert(await script('document.getElementById("extra-panel").scrollWidth<=document.getElementById("extra-panel").clientWidth'))
        await shot('add-mobile')
        await click('#extra-cancel')
        await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
        await input('#language','zh','change')
        await click('#status .actions .primary')
        await click('#add-engine')
        await click('#add-games')
        await wait(120)
        await shot('add')
        await click('#extra-confirm')
        await until('document.querySelector("#status h1").innerText==="组件已添加"')
        assert.equal(await script('document.querySelector("#status .actions .primary").textContent'),"退出安装程序")
        const now=JSON.parse(await readFile(join(path,'.tenon-install.json'),'utf8'))
        assert.deepEqual([...new Set(now.files.map(e=>e.group))].sort(),['bid','editor','engine','games'])
        await shot('added')
        const full=await readFile(join(path,'.tenon-install.json'),'utf8')
        const openRemove=()=>script('Array.from(document.querySelectorAll("#status .actions button")).find(b=>'+
            '["移除组件","Remove components"].includes(b.innerText)).click()')
        await openRemove()
        await until('document.querySelector("#extra-panel[open]")')
        assert(await script('document.getElementById("extra-confirm").disabled'))
        assert(await script('!document.querySelector("#remove-editor")'))
        await click('#remove-engine')
        assert(await script('!!document.querySelector("#remove-bid:checked:disabled")'))
        await wait(120)
        await shot('remove')
        await click('#extra-cancel')
        assert.equal(await readFile(join(path,'.tenon-install.json'),'utf8'),full)
        await input('#language','en','change')
        await call('Emulation.setDeviceMetricsOverride',{width:390,height:810,deviceScaleFactor:1,mobile:true})
        await openRemove()
        await click('#remove-bid')
        await click('#remove-engine')
        await click('#remove-engine')
        assert(await script('!!document.querySelector("#remove-bid:checked:enabled")'))
        await wait(120)
        assert(await script('document.getElementById("extra-panel").scrollWidth<=document.getElementById("extra-panel").clientWidth'))
        await shot('remove-mobile')
        await click('#extra-cancel')
        await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
        await input('#language','zh','change')
        await openRemove()
        await click('#remove-games')
        await click('#extra-confirm')
        await until('document.querySelector("#status h1").innerText==="组件已移至恢复目录"')
        const after=JSON.parse(await readFile(join(path,'.tenon-install.json'),'utf8'))
        assert.deepEqual(after.files,now.files.filter(e=>e.group!=='games'))
        const backups=(await readdir(path)).filter(s=>s.startsWith('Tenon-Recovery-'))
        assert.equal(backups.length,1)
        const backup=join(path,backups[0])
        assert.equal(await readFile(join(backup,'.tenon-install.json'),'utf8'),full)
        for(const e of now.files.filter(e=>e.group==='games')){
            await assert.rejects(stat(join(path,e.path)),{code:'ENOENT'})
            assert.equal((await stat(join(backup,e.path))).size,e.bytes)
        }
        await shot('removed')
        await click('#status .actions .primary')
        await click('#add-games')
        await click('#extra-confirm')
        await until('document.querySelector("#status h1").innerText==="组件已添加"')
        assert.equal(await readFile(join(path,'.tenon-install.json'),'utf8'),full)
    }
    await click('#status .actions button')
    await until('!document.getElementById("install").disabled&&!document.querySelector("#plan").hidden')
    await click('#close')
    console.log(mode==='--add'?'Extension OK':mode?'Selective repair OK':'Read-only audit OK','| components, language switch and files',files.length)
})
