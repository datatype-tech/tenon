/** Run the Windows setup host under Wine and drive its local window in an isolated Chrome profile. */
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,mkdir,readdir} from 'node:fs/promises'
import {win32 as path} from 'node:path'
import {browser} from './chrome.mjs'

const [url,folder,images,mode]=process.argv.slice(2)
assert.equal(mode,'--wine-fixture')
assert(folder.startsWith('Z:\\')&&folder.endsWith('\\安装 测试\\Tenon'))
assert.deepEqual(await readdir(folder.slice(2).replaceAll('\\','/')),[])
if(images)await mkdir(images,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const until=async test=>{
        for(let i=0;i<1200;i++){
            assert.deepEqual(errors,[])
            if(await script(test))return
            await wait(50)
        }
        throw Error(test+'\n'+await script('document.body.innerText'))
    }
    const click=id=>script('el('+JSON.stringify(id)+').click()')
    const input=(id,value,event='input')=>script('((el)=>{el.value='+JSON.stringify(value)+
        ';el.dispatchEvent(new Event("'+event+'"))})(el('+JSON.stringify(id)+'))')
    const shot=async name=>{
        if(!images)return
        await wait(160)
        const data=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(images+'/setup-win-'+name+'.png',Buffer.from(data.data,'base64'))
    }
    for(const domain of ['Page','Runtime','Log'])await call(domain+'.enable')
    await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
    await call('Page.navigate',{url})
    await until('!!document.querySelector("#games")')
    await script('window.el=id=>document.getElementById(id)')
    await until('el("system").textContent==="Windows x64"&&document.querySelector(".emblem").naturalWidth===1024')
    assert.equal(await script('el("language").value'),'zh')
    assert(await script('el("engine").disabled&&!el("engine").checked&&el("bid").disabled&&!el("bid").checked'))
    assert(await script('el("games").checked&&el("editor").checked'))
    assert.match(await script('el("items").innerText'),/WSL/)
    await input('path','C:\\Tenon')
    await until('!el("install").disabled')
    await shot('zh')
    await input('language','en','change')
    await until('!el("install").disabled&&el("install").innerText.includes("Install")')
    await shot('en')
    await input('path','C:\\')
    await until('el("install").disabled&&!el("error").hidden')
    await click('browse')
    await until('el("picker").open&&!el("choose").disabled')
    const drives=await script('document.querySelector("#picker nav").innerText')
    assert(drives.includes('Z:\\')&&drives.includes('C:\\'))
    await input('location',path.dirname(folder))
    await click('visit')
    await until('!el("choose").disabled&&el("selection").textContent==='+JSON.stringify(folder))
    await input('child','bad:name')
    await until('el("choose").disabled&&el("directory-info").classList.contains("issue")')
    await input('child','Tenon')
    await until('!el("choose").disabled&&el("selection").textContent==='+JSON.stringify(folder))
    await shot('folders')
    await click('choose')
    await until('!el("install").disabled')
    assert.equal(await script('el("path").value'),folder)
    await click('install')
    await until('!el("status").hidden&&el("status").querySelector("h1").textContent==="Installation complete"')
    assert.equal(await script('document.querySelector("#status .primary").textContent'),'Open editor')
    assert.equal(await script('el("play").querySelectorAll("button").length'),2)
    assert.equal(await script('el("sample").options.length'),13)
    await input('sample','counterform','change')
    assert.match(await script('el("sample-help").textContent'),/left dial|左盘/)
    await shot('done')
    await click('close')
    console.log('Windows picker, English and Chinese, WSL fallback, drive roots and Unicode install passed')
})
