/** Exercise import, sampling and scene edits against both the CPU service and
 * the standalone Wasm editor. Never use screenshots in place of engine data. */
import {machine} from './ide_motion.mjs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

export async function actor({call,evaluate,script,click,until},backend) {
    const asset=fileURLToPath(new URL('../../samples/library/characters/Courier_L2.glb',import.meta.url))
    const track=fileURLToPath(new URL('../../templates/motion/Courier.tnam',import.meta.url))
    await evaluate('window.beforeActor=app.scene.text;window.fileTest=document.body.appendChild(document.createElement("input"));'+
        'fileTest.hidden=true;fileTest.multiple=true;fileTest.type="file"')
    const {root}=await call('DOM.getDocument')
    const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'body>input[type=file]:last-child'})
    await call('DOM.setFileInputFiles',{nodeId,files:[asset,track]})
    await evaluate('await api.upload([new File([fileTest.files[0]],"Courier.glb"),fileTest.files[1]],"assets");fileTest.remove()')
    await until('app.files.has("assets/Courier.glb")')
    if(backend==='Wasm'){
        await evaluate('api.folder("assets")')
        await until(`document.querySelector('#asset-list [data-path="assets/Courier.glb"] img')?.naturalWidth===224`)
    }
    await evaluate('await api.open("assets/Courier.glb")')
    await until('!!app.tab.mesh&&!!document.querySelector("#model-play")')
    assert.equal(await script('app.tab.mesh.joints'),50)
    assert.equal(await script('app.tab.mesh.clips.length'),13)
    assert(await script('document.querySelector(".model-count").innerText.startsWith("'+backend+'")'))
    assert(await script('document.getElementById("model-play").disabled'))
    async function change(id,value) {
        await evaluate('const f=document.getElementById("model-'+id+'");f.value='+JSON.stringify(value)+';f.onchange()')
        await until('document.querySelector(".model-busy")?.hidden')
    }
    await change('clip','Walk')
    await click('#model-play')
    await until('app.tab.shot.time>.2')
    await click('#model-play')
    await until('document.querySelector(".model-busy")?.hidden')
    await change('time',.3)
    await evaluate('document.querySelector(".model-stage").dispatchEvent(new WheelEvent("wheel",{deltaY:-120,cancelable:true}))')
    await until('!!app.tab.shot.camera&&Math.abs(app.tab.lens.eye[2]-app.tab.shot.camera.pos[2])<.0001')
    await click('.model-tools [aria-label="重置视角"]')
    await until('!app.tab.shot.camera&&document.querySelector(".model-busy").hidden')
    await click('[aria-label="添加模型到场景"]')
    await until('app.selected==="Courier"&&!!document.getElementById("clip-choice")')
    const props='app.scene.byName.get("Courier").properties'
    assert.equal(await script(props+'.clip'),'Walk')
    assert.equal(await script(props+'.offset'),.3)
    async function set(name) {
        await evaluate('const f=id=>document.getElementById("clip-"+id);f("choice").value='+JSON.stringify(name)+
            ';f("choice").onchange();f("speed").value=1.3;f("offset").value=.17;f("loop").checked=false')
        await click('[aria-label="应用动作"]')
        await until('!document.getElementById("inspector").inert&&('+props+'.clip||"")==='+JSON.stringify(name))
    }
    await set('Run')
    assert.equal(await script(props+'.speed'),1.3)
    assert.equal(await script(props+'.loop'),false)
    await set('')
    for(const key of ['speed','offset','clip','loop'])assert.equal(await script('"'+key+'" in '+props),false)
    assert.equal(await script(props+'.src'),'Courier.glb')
    await click('#undo')
    await until(props+'.clip==="Run"')
    await evaluate('const ed=await import("./editor.js");ed.replace(app.tab,beforeActor)')
    await until('app.scene.text===beforeActor&&!app.scene.byName.has("Courier")')
    await evaluate('api.select("Statue")')
    await machine({call,evaluate,script,click,until},backend)
}
