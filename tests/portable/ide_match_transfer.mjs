import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {makeRunner} from './match_actor.mjs'

/** Repair an unmatched pose joint, render, undo a scale edit, then reload the saved links. */
export async function testTransfer({project,click,script,evaluate,until,change,press,ready,shot}){
    const path='assets/Courier.match.json'
    const original=await readFile(join(project,path),'utf8')
    const {link}=await makeRunner(join(project,'assets'))
    await evaluate('await api.refresh();await api.open("'+path+'","visual")')
    await ready()
    await script('window.m=app.tab.match;true')
    await evaluate('const select=document.querySelector(\'[aria-label="关联动作库"]\');'+
        'select.value="assets/'+link.source+'";select.dispatchEvent(new Event("change"))')
    await until('m.data.libraries?.[0].transfer&&document.querySelector(".rig-stage").dataset.failed==="true"')
    assert(await script('document.querySelector(".rig-pending").textContent.includes("FootL")'))
    await click('[aria-label="通道映射 · 1"]')
    await until('!!document.querySelector("#modal .rig-map-list select")')
    await evaluate('const sel=document.querySelector(\'#modal [aria-label="FootL"]\');'+
        'if(sel.getAttribute("aria-invalid")!=="true")throw Error("Expected a missing channel");'+
        'sel.value=[...sel.options].find(o=>o.text==="Ankle").value;sel.dispatchEvent(new Event("change"))')
    await until('!document.querySelector("#modal .rig-map-list select[aria-invalid=true]")')
    await shot('transfer-map')
    await click('#modal [data-answer="yes"]')
    await ready()
    await change('检索范围','Runner')
    assert(await script('m.pose.retargeted&&m.pose.bakedClips===1&&m.pose.bakedBytes>0&&'+
        'm.pose.state==="疾跑"&&m.pose.clip==="Jog"&&m.pose.nodes.some(n=>n.name==="FootL")&&!m.pose.nodes.some(n=>n.name==="Ankle")'))
    await change('位移倍率 · 1',1.25)
    assert.equal(await script('m.data.libraries[0].transfer.ratio'),1.25)
    await script('edit.undo()')
    await until('m.data.libraries[0].transfer.ratio===undefined')
    await ready()
    await press('重定向表情 · 1')
    await evaluate('await api.save(true)')
    const data=JSON.parse(await readFile(join(project,path),'utf8'))
    assert.deepEqual(data.libraries,[{...link,transfer:{...link.transfer,face:false}}])
    await evaluate('await api.close(app.tab,true);await api.open("'+path+'","visual")')
    await ready()
    await script('window.m=app.tab.match;true')
    await change('检索范围','Runner')
    assert(await script('m.pose.retargeted&&m.pose.library==="Runner"&&m.pose.clip==="Jog"'))
    await script('document.querySelector(\'[aria-label="位移倍率 · 1"]\').scrollIntoView({block:"center"})')
    await until('core.$("toast").hidden')
    await shot('transfer')
    await press('解除关联 Runner')
    assert(await script('!m.data.libraries&&m.pose.bakedClips===0&&!m.pose.retargeted'))
    assert.deepEqual(await script('m.data'),JSON.parse(original))
    await evaluate('edit.change(app.tab,{changes:{from:0,to:app.tab.cm.doc.length,insert:'+JSON.stringify(original)+'}});'+
        'await api.save(true)')
    await until('m.source===core.textOf(app.tab)')
    await ready()
}
