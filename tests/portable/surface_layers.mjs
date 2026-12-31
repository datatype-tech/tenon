import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readAsset,encodeAsset} from '../../editor/ide/web/surface-asset.js'

/** Keep parent-relative maps and nested, named constants across independent round trips. */
export function layerFiles(){
    const base='assets/A/Celadon.material.json',child='assets/B/Dye.material.json'
    const leaf='assets/Leaf.material.json'
    const original=JSON.parse(readFileSync(new URL('../../samples/levels/Celadon.material.json',import.meta.url),'utf8'))
    original.emissive_map='Glow.png'
    const docs=new Map([[base,JSON.stringify(original)]])
    const lookup=path=>docs.get(path)
    const set=(path,parent,params)=>docs.set(path,JSON.stringify({version:1,parent,params}))
    const patch={nodes:{Rough:.21},metallic:.48}
    set(child,'../A/Celadon.material.json',{nodes:{Rough:.9,Glaze:[.1,.3,.6]},metallic:.18})
    set(leaf,'B/Dye.material.json',patch)
    const info={}
    const resolved=readAsset(lookup(leaf),leaf,lookup,info)
    assert.deepEqual(info.ancestors,[child,base])
    assert.equal(info.parent.metallic,.18)
    assert.equal(resolved.metallic,.48)
    assert.equal(resolved.emissive_map,'A/Glow.png')
    assert.equal(resolved.surface_graph.nodes.find(n=>n.id==='Rough').value,.21)
    assert.deepEqual(resolved.surface_graph.nodes.find(n=>n.id==='Glaze').value,[.1,.3,.6])
    assert.deepEqual(JSON.parse(encodeAsset(resolved,leaf,info,lookup)),JSON.parse(lookup(leaf)))
    const reset=JSON.parse(encodeAsset(info.parent,leaf,info,lookup))
    assert.deepEqual(reset,{version:1,parent:'B/Dye.material.json'})
    const depth=JSON.parse(lookup(child)),self=JSON.parse(lookup(leaf))
    const slots={...depth,emissive_map:'Maps/Glow.png'}
    const metadata={}
    docs.set(child,JSON.stringify(slots))
    const tinted=readAsset(lookup(leaf),leaf,lookup,metadata)
    assert.equal(tinted.emissive_map,'B/Maps/Glow.png')
    assert.deepEqual(JSON.parse(encodeAsset(tinted,leaf,metadata,lookup)),self)
    const blue={...tinted,emissive_map:'Blue.png'}
    const encoded=encodeAsset(blue,leaf,metadata,lookup)
    assert.deepEqual(JSON.parse(encoded),{...self,emissive_map:'Blue.png'})
    const details={}
    assert.deepEqual(readAsset(encoded,leaf,lookup,details),blue)
    assert.deepEqual(details.maps,['emissive_map'])
    for(const invalid of [null,'../../bad.png','','test.tvt','/Glow.png','C:\\bad.png'])
        assert.throws(()=>encodeAsset({...tinted,emissive_map:invalid},leaf,metadata,lookup))
    assert.throws(()=>encodeAsset({...tinted,opacity_map:'Mask.png'},leaf,metadata,lookup))
    docs.set(child,JSON.stringify(depth))
    const saved=lookup(child)
    for(const parent of ['../Leaf.material.json','Missing.material.json','../../Outside.material.json','Wrong.png',12]){
        set(child,parent)
        assert.throws(()=>readAsset(lookup(leaf),leaf,lookup))
    }
    for(const params of [{metallic:4},{nodes:{Rough:[1,0,0]}},{nodes:{Gone:1}},[],{},null]){
        set(child,'../A/Celadon.material.json',params)
        assert.throws(()=>readAsset(lookup(leaf),leaf,lookup))
    }
    docs.set(child,saved)
    let name='Leaf.material.json'
    for(let i=0;i<7;i++){
        const next='Layer'+i+'.material.json'
        set('assets/'+next,name)
        name=next
        const path='assets/'+name,load=()=>readAsset(lookup(path),path,lookup)
        if(i===6)assert.throws(load)
        else assert.deepEqual(load(),resolved)
    }
    assert.deepEqual(JSON.parse(lookup(base)),original)
}
