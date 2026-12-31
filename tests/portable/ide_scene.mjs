import assert from 'node:assert/strict'
import {materials} from './ide_materials.mjs'

/** Use Chrome's drop handler, not a synthetic call to a button callback. In
 * particular DataTransfer contents are only available until drop returns. */
export async function authoring({call,script,evaluate,click,until}){
    const key=async code=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:code,code})
    }
    const rename=async text=>{
        await key('F2')
        await until('document.querySelector("#modal").open')
        await call('Input.insertText',{text})
        await key('Enter')
        await until('app.selected==='+JSON.stringify(text))
    }
    async function drop(path,selector,entity=false) {
        const point=await script('(()=>{const el=document.querySelector('+JSON.stringify(selector)+');'+
            'el.scrollIntoView({block:"nearest"});const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()')
        const item={mimeType:'application/x-tenon-'+(entity?'entity':'path'),
            data:entity?JSON.stringify(['assets/Atrium.tnm',path]):path}
        const data={items:[item],dragOperationsMask:entity?16:1}
        for(const type of ['dragEnter','dragOver','drop'])await call('Input.dispatchDragEvent',{type,...point,data})
    }
    await materials({script,evaluate,click,until})
    const first=await script('app.scene.model.triangles')
    await evaluate("app.settings.preview=640;window.original=app.scene.text")
    await drop('assets/Sculpture/marble_bust_01.gltf','#viewport')
    await until('app.selected==="marble_bust_01"')
    assert(await script('app.scene.byName.get(app.selected).properties.src==="Sculpture/marble_bust_01.gltf"'))
    assert(await script('app.scene.model.triangles>'+first))
    await rename('Portrait')
    assert(await evaluate('return api.patch([{op:"add",entity:"Game",kind:"group",name:"Display"}],"Display")'))
    await drop("Portrait","[data-id=Display]",true)
    await until('app.scene.nodes.find(n=>n.name==="Portrait").parent==="Display"')
    const stable=await script('app.scene.text')
    const error=await evaluate('try{await api.moveEntity("Display","Portrait")}catch(e){return e.message}')
    assert.match(error,/下级实体/)
    assert.equal(await script('app.scene.text'),stable)
    await evaluate('api.select("Concrete")')
    await drop('assets/mossy_cobblestone/Diffuse.jpg','[data-slot=albedo_map]')
    await until('app.scene.byName.get("Concrete").properties.albedo_map==="mossy_cobblestone/Diffuse.jpg"')
    await rename('Stone')
    assert(await script('app.scene.nodes.some(n=>n.values.material==="Stone")&&!app.scene.nodes.some(n=>n.values.material==="Concrete")'))
    await click('#undo')
    await until('app.scene.byName.has("Concrete")')
    assert(await script('app.scene.nodes.some(n=>n.values.material==="Concrete")&&!app.scene.nodes.some(n=>n.values.material==="Stone")'))
    await evaluate('edit.replace(app.tab,original)')
    await until('app.scene.text===original')
    assert.equal(await script('app.scene.model.triangles'),first)
    assert.equal(await script('app.issues.length'),0)
    await click('#source')
    await evaluate('edit.replace(app.tab,original.replace("Statue {","Statue {\\n    broken=;\\n"))')
    await until('app.issues.some(i=>i.source==="TML")')
    const line=await script('app.issues.find(i=>i.source==="TML").line')
    assert(await script('app.tab.cm.doc.line('+line+').text.includes("broken=;")'))
    await evaluate('edit.replace(app.tab,original.replace("marble_bust_01.gltf","missing.glb"))')
    await until('app.issues.some(i=>i.message.includes("missing.glb"))')
    assert(await script('app.graph.edges.some(e=>e.entity==="Statue"&&e.to.endsWith("missing.glb"))'))
    await evaluate('edit.replace(app.tab,original)')
    await until('!app.issues.length&&app.graph.edges.some(e=>e.entity==="Statue"&&e.to.endsWith("marble_bust_01.gltf"))')
    await click('#visual')
    await evaluate('api.select("Statue")')
}
