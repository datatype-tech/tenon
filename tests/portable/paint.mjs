import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inspectGraph,initial,labels,pins,sources} from '../../editor/ide/web/paint-schema.js'
import {material,recipe,presets,rename,remove,insert} from '../../editor/ide/web/paint-model.js'
import {session} from '../../editor/ide/web/paint-session.js'
import {swatches} from '../../editor/ide/web/paint-swatch.js'
import {validate,channels} from '../../editor/ide/web/surface-data.js'
import {readAsset,encodeAsset} from '../../editor/ide/web/surface-asset.js'
import {studio} from '../../editor/ide/web/surface-studio.js'

export function paint(read){
    const path='assets/Celadon.material.json'
    const uri=new URL('../../samples/levels/Celadon.material.json',import.meta.url)
    const source=readFileSync(uri,'utf8'),props=readAsset(source,path)
    const g=props.surface_graph
    assert.deepEqual(validate(props),props)
    const original=structuredClone(props)
    for(const key of Object.keys(presets)){
        const base={color:[.3,.4,.5],roughness:.2,metallic:0,emission:[0,0,0]}
        const doc=material(base,recipe(key,base))
        const serialized=encodeAsset(doc,path)
        assert.deepEqual(readAsset(serialized,path),doc)
        const scene=read(studio('assets/Stage.tnm',doc))
        assert.deepEqual(channels(scene.entries.get('Surface').values),doc)
        const {order}=inspectGraph(doc.surface_graph,doc)
        assert.equal(swatches(order).size,order.length)
    }
    const order=inspectGraph(g,props).order
    const images=swatches(order,32)
    assert.deepEqual(images.get('Glaze').slice(0,4),new Uint8ClampedArray([60,148,137,255]))
    assert.equal(new Set(images.get('Dust')).size>50,true)
    assert.deepEqual(props,original)
    for(const op of Object.keys(labels)){
        const doc=structuredClone(g)
        const id=insert(doc,op,{x:30,y:0},'UV')
        const n=doc.nodes.find(n=>n.id===id)
        if(Object.hasOwn(initial,op))assert.deepEqual(n.value,initial[op])
        for(const pin of Object.keys(pins(op)))assert(n[pin])
        doc.outputs.color=id
        const asset={surface_graph:doc}
        if(sources[op]){
            assert.throws(()=>validate(asset))
            asset[sources[op]]='A.png'
        }
        const info=inspectGraph(doc,asset)
        assert.equal(info.used.has(id),true)
        assert.equal(swatches(info.order,8).has(id),!sources[op])
        rename(doc,id,'Named')
        assert.equal(doc.outputs.color,'Named')
        remove(doc,'Named')
        assert(!doc.outputs.color)
    }
    const errors=[]
    const v=session(props,()=>{},message=>errors.push(message))
    const snapshot=JSON.stringify(v.graph)
    v.connect('Flutes','a','Tint')
    assert.equal(errors.length,1)
    assert.equal(JSON.stringify(v.graph),snapshot)
    assert(!v.canUndo())
    v.edit(doc=>rename(doc,'Flutes','Stripes'))
    assert.equal(v.graph.outputs.height,'Stripes')
    assert.equal(v.info.table.get('Inset').a,'Stripes')
    v.undo(-1)
    assert(!v.dirty())
    v.connect('$output','opacity','Dust')
    assert(!v.canRedo())
    assert.deepEqual(props,original)
    for(const bad of [{...g,outputs:{}},{...g,size:3},{...g,nodes:g.nodes.concat(g.nodes[0])},
                      {...g,nodes:[{id:'A',op:'unknown'}]},[],null,{},42,'null']){
        assert.throws(()=>validate({surface_graph:bad}))
    }
    assert.throws(()=>readAsset(source.replace('"size": 256','"size": 256, "size": 128'),path))
    assert.throws(()=>validate({...props,albedo_map:'x.tvt'}))
    assert.throws(()=>validate({...props,normal_map:'n.png'}))
    assert.doesNotThrow(()=>validate({...props,emissive_map:'x.tvt'}))
}
