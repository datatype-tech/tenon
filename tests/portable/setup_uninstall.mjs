import assert from 'node:assert/strict'
import {readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'

/** Check the dedicated confirmation against an isolated installation with a marker project. */
export async function uninstall({call,script,click,input,until,shot,path,receipt,files}){
    const personal=join(path,'User Project','Original.bid')
    assert.equal(await readFile(personal,'utf8'),'Installer smoke test marker\n')
    await click('#uninstall')
    await until('document.querySelector("#uninstall-panel").open')
    assert(await script('document.querySelector("#uninstall-confirm").disabled'))
    assert.equal(await script('document.querySelector("#uninstall-path").textContent'),path)
    await shot('uninstall')
    await click('#uninstall-ack')
    assert(!await script('document.querySelector("#uninstall-confirm").disabled'))
    await click('#uninstall-cancel')
    assert.equal(await readFile(join(path,'.tenon-install.json'),'utf8'),receipt)
    await input('#language','en','change')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:760,deviceScaleFactor:1,mobile:true})
    await click('#uninstall')
    await until('document.querySelector("#uninstall-panel").open')
    assert(await script('document.querySelector("#uninstall-confirm").disabled'))
    assert.equal(await script('document.querySelector("#uninstall-title").textContent'),'Uninstall Tenon')
    await click('#uninstall-ack')
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector("#uninstall-panel"))'))
    await shot('uninstall-mobile')
    await click('#uninstall-confirm')
    await until('document.querySelector("#status h1").textContent==="Tenon uninstalled"')
    await input('#language','zh','change')
    await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
    await until('document.querySelector("#status h1").textContent==="卸载完成"')
    assert(await script('!document.querySelector("#uninstall")'))
    assert.equal(await readFile(personal,'utf8'),'Installer smoke test marker\n')
    for(const name of ['.tenon-install.json','.tenon-repair.lock',...files.map(e=>e.path)])
        await assert.rejects(stat(join(path,name)),{code:'ENOENT'})
    await shot('uninstalled')
    await click('#close')
    console.log('Uninstall verified',files.length,'files, user project retained')
}
