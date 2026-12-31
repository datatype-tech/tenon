import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'

export async function testTeam({click,script,evaluate,until,call,project}){
    const size=(width,height,mobile=false)=>call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1})
    const visible=selector=>'!!document.querySelector('+JSON.stringify(selector)+')'
    const wait=selector=>until(visible(selector)+' && !document.querySelector(".team-window[aria-busy]")')
    const pick=async selector=>{await wait(selector);await click(selector)}
    const set=(selector,value)=>script('((e)=>{e.value='+JSON.stringify(value)+
        ';e.dispatchEvent(new Event("input"))})(document.querySelector('+JSON.stringify(selector)+'))')
    const shot=async id=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'team-'+id+'.png'),Buffer.from(data,'base64'))
    }
    const scene=join(project,'assets/Workshop.tnm')
    const before=await readFile(scene,'utf8')
    await size(1440,900)
    await evaluate('await api.open("assets/Workshop.tnm","source")')
    await click('#project')
    await pick('#popup [title="工程协作…"]')
    await pick('.tm-nav [data-group=base]')
    await wait('.tm-new input')
    await set('.tm-new input','展厅 · 初稿')
    await click('.tm-new .primary')
    await pick('.tm-nav [data-group=inbox]')
    await wait('.tm-foot [title="打开协作包"]')
    const archive=await readFile(join(project,'../Lamp.tnchange'),'base64')
    await evaluate('const file=new File([Uint8Array.from(atob("'+archive+'"),c=>c.charCodeAt(0))],"Lamp.tnchange");'+
        'const selection=new DataTransfer();selection.items.add(file);'+
        'document.querySelector(".team-window").dispatchEvent(new DragEvent("drop",{dataTransfer:selection}))')
    await wait('.tm-clash')
    assert.equal(await script('document.querySelectorAll(".tm-clash").length'),2)
    assert(await script('document.querySelector("[data-team-apply]").disabled'))
    await pick('[aria-label="Jar · pos · 本地"]')
    await wait('.tm-clash.decided')
    await shot('desktop')
    await size(390,844,true)
    await until('innerWidth===390')
    await shot('mobile')
    assert(await script('document.querySelector(".team-window").scrollWidth<=innerWidth'))
    await pick('[aria-label="Jar · roughness · 传入"]')
    await wait('[data-team-apply]:enabled')
    assert(await script('document.querySelector(".tm-patch").textContent.includes("3.4")'))
    await click('[data-team-apply]')
    await until(visible('#modal[open] [data-answer=yes]'))
    await click('#modal [data-answer=yes]')
    await wait('.tm-entry [title="撤销"]')
    const after=await readFile(scene,'utf8')
    assert(after.includes('fov=42')&&after.includes('pos=-0.4,1,0')&&after.includes('intensity=3.4')&&after.includes('roughness=0.18'))
    assert.equal(await script('core.textOf(app.tab)'),after)
    assert.equal(await readFile(join(project,'design.md'),'utf8'),'Wide angle\n灯光分组\nKey light\n')
    await pick('.tm-nav [data-group=base]')
    await pick('.tm-entry [title="比较并导出"]')
    await wait('.tm-list [type=checkbox]')
    assert.equal(await script('document.querySelectorAll(".tm-list [type=checkbox]").length'),5)
    await click('.tm-list [type=checkbox]')
    await set('.tm-label','已确认')
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:join(project,'..')})
    await pick('.tm-foot [title="导出协作包"]:enabled')
    await wait('.tm-nav [data-group=undo]')
    let file
    for(let i=0;i<60&&!file;i++){
        file=await readFile(join(project,'../已确认.tnchange')).catch(()=>null)
        if(!file)await pause(100)
    }
    assert(file?.length>200&&file.toString('ascii',0,2)==='PK')
    await pick('.tm-nav [data-group=undo]')
    await pick('.tm-entry [title="撤销"]')
    await until(visible('#modal[open] [data-answer=yes]'))
    await click('#modal [data-answer=yes]')
    await wait('.tm-entry [title="撤销"]')
    assert.equal(await readFile(scene,'utf8'),before)
    assert.equal(await script('core.textOf(app.tab)'),before)
    await click('.team-window [title="关闭协作"]')
    await until('!document.querySelector(".team-window")')
}
