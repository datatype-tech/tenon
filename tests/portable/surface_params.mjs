import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readAsset,linkedSource} from '../../editor/ide/web/surface-asset.js'
import {surfaceSource} from '../../editor/ide/web/surface-data.js'
import {differences,specialize,surfacePlan} from '../../editor/ide/web/surface-params.js'
import {signals,signalPreview} from '../../editor/ide/web/logic-finish.js'
import {declarations,materialChecks} from '../../editor/ide/web/surface-index.js'

/** Round-trip sparse overrides through Tenon's own outline and the editor's source patcher. */
export function instances(read,linked,file){
    const parent=readAsset(readFileSync(new URL('../../samples/levels/Celadon.material.json',import.meta.url),'utf8'),file)
    const inputs={normal_map:'A.png',occlusion_map:'B.png'}
    const detail={normal_scale:32,occlusion_strength:0,attenuation_color:[.91,.02,.72],
        attenuation_distance:1.2,alpha:'mask',opacity:.68,cutoff:.23}
    const updated=specialize(inputs,JSON.stringify(detail))
    assert.deepEqual(updated,{...inputs,...detail})
    assert.deepEqual(JSON.parse(differences(inputs,updated)),detail)
    for(const bad of [{alpha:0},{alpha:'fade'},{normal_scale:-1},{normal_scale:32.01},{occlusion_strength:1.1},
        {attenuation_color:[1,1,1]},{attenuation_distance:1e-7},{opacity:true},{cutoff:-.1}])
        assert.throws(()=>specialize(inputs,JSON.stringify(bad)))
    assert.throws(()=>specialize({},'{"normal_scale":1}'))
    assert.throws(()=>specialize({},'{"occlusion_strength":1}'))
    const saved=structuredClone(parent)
    const patch={metallic:.12,nodes:{Glaze:[.96,.27,.02],Rough:.8}}
    const props=specialize(parent,JSON.stringify(patch))
    assert.deepEqual(parent,saved)
    assert.equal(props.surface_graph.nodes.find(n=>n.id==='Rough').value,.8)
    assert.deepEqual(JSON.parse(differences(parent,props)),patch)
    assert.equal(differences(parent,saved),undefined)
    const v={mode:'instance',name:'Ember',source:'Stone',entry:()=>linked.entries.get('Stone'),
        objects:['North'],parent,props}
    const edited=read(surfaceSource(linked,surfacePlan(v)))
    edited.path=linked.path
    const fields=edited.entries.get('Ember').values
    assert.equal(edited.entries.get('North').values.material,'Ember')
    assert.equal(edited.entries.get('Statue').values.material,'Stone')
    assert.equal(fields.material_file,'../finishes/Stone.material.json')
    assert.deepEqual(JSON.parse(fields.material_params),patch)
    assert.deepEqual(specialize(parent,fields.material_params),props)
    let reads=0
    const check=materialChecks(path=>{
        reads++
        assert.equal(path,file)
        return JSON.stringify({version:1,...parent})
    })
    const rows=declarations(edited.path,edited.nodes,()=>12)
    assert.deepEqual(check(edited.path,rows),[])
    const row=rows.find(item=>item.name==='Ember')
    for(const patch of [{params:'{"nodes":{"Absent":1}}'},{file:undefined},{type:'box'},{file:'X.png'},{conflict:'roughness'}]){
        const [issue]=check(edited.path,[{...row,...patch}])
        assert.equal(issue.file,edited.path)
        assert.equal(issue.line,12)
        assert.equal(issue.level,'error')
        assert.match(issue.detail,/Ember/)
    }
    assert.equal(reads,1)
    const stale=materialChecks(()=>JSON.stringify({version:1}))
    assert.equal(stale(edited.path,rows).length,1)
    const effects=signals(edited,new Map([
        ['North.color.g',.52],['Ember.emission.b',3.1],['Ember.metallic',.82],['North.x',1.3],['Missing.amount',1]
    ]))
    assert.equal(effects.length,4)
    assert.equal(effects[0].target,effects[1].target)
    assert(!effects.at(-1).target)
    const text=signalPreview(edited,effects,path=>{assert.equal(path,file);return parent})
    const preview=read(text)
    const applied=specialize(parent,preview.entries.get('Ember').values.material_params)
    assert.deepEqual(applied.color,[props.color?.[0]??1,.52,props.color?.[2]??1])
    assert.equal(applied.metallic,.82)
    assert.equal(applied.emission[2],3.1)
    assert.deepEqual(applied.surface_graph,props.surface_graph)
    assert.deepEqual(edited.entries.get('Ember').values,fields)
    assert.deepEqual(parent,saved)
    const inputsRows=signals(edited,new Map([
        ['North.node.Glaze.r',.91],['Ember.node.Rough',.38],['Ember.node.Glaze.b',.91]
    ]))
    assert.equal(inputsRows.length,3)
    const changedNodes=read(signalPreview(edited,inputsRows,()=>parent))
    const params=changedNodes.entries.get('Ember').values.material_params
    assert.deepEqual(JSON.parse(params),{metallic:.12,nodes:{Glaze:[.91,.27,.91],Rough:.38}})
    assert.deepEqual(specialize(parent,params).surface_graph.nodes.find(n=>n.id==='Glaze').value,[.91,.27,.91])
    assert.deepEqual(parent,saved)
    assert.equal(signalPreview(edited,[],()=>assert.fail('unexpected read')),edited.text)
    const plain=read('level Stage {entity Wall {type=box; pattern=wood; color=0.1,0.4,0.3;} }')
    plain.path='assets/Stage.tnm'
    const change=signals(plain,new Map([['Wall.color.b',.93],['Wall.emission.g',.6]]))
    const sample=read(signalPreview(plain,change)).entries.get('Wall').values
    assert.deepEqual(sample.color,[.1,.4,.93])
    assert.deepEqual(sample.tint,[.1,.4,.3])
    assert.deepEqual(sample.emission,[0,.6,0])
    assert(!plain.entries.get('Wall').values.tint)
    const bound=read(linkedSource(edited,file,['South']).text)
    assert.equal(bound.entries.get('South').values.material,'Stone')
    const adjusted={...v,mode:'override',entry:()=>edited.entries.get('Ember'),source:'Ember',props:{...props,metallic:.54}}
    const changed=read(surfaceSource(edited,surfacePlan(adjusted)))
    assert.equal(JSON.parse(changed.entries.get('Ember').values.material_params).metallic,.54)
    const reset=read(surfaceSource(changed,surfacePlan({...adjusted,props:parent})))
    assert(!Object.hasOwn(reset.entries.get('Ember').values,'material_params'))
    assert.equal(reset.entries.get('North').values.material,'Ember')
    assert.throws(()=>differences(parent,{...props,pattern:'wood'}))
    const wired=structuredClone(props)
    wired.surface_graph.outputs.color='Gold'
    assert.throws(()=>differences(parent,wired))
    for(const bad of ['{}','{"metallic":1,"metallic":0}','{"color":[1,2,0]}','{"nodes":{"Unknown":1}}',
        '{"nodes":{"Rough":true}}','{"nodes":{"Rough":-1025}}','{"nodes":{"Rough":0,"Rough":1}}',
        '{"nodes":{"Glaze":1}}','{"nodes":{"Flutes":2}}','{"albedo_map":"missing.png"}','{"nodes":{}}',
        '{"nodes":{"__proto__":1}}','{"nodes":{"constructor":true}}','{"amount":1}'+' '.repeat(16384)])
        assert.throws(()=>specialize(parent,bad),bad)
}
