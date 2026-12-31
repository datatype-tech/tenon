import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {channels,validate,encode,decode,lanes,fields} from '../../editor/ide/web/timeline-format.js'
import {createLane,plus,remove} from '../../editor/ide/web/timeline-keys.js'
import {availableProperties,seedProperty,authoredSurface,variantTargets,materialOptions} from '../../editor/ide/web/timeline-properties.js'
import {readAsset} from '../../editor/ide/web/surface-asset.js'

/** Use an actual linked material for default values and alias conflict checks. */
const name='assets/Celadon.material.json'
const original=readAsset(readFileSync(new URL('../../samples/levels/Celadon.material.json',import.meta.url),'utf8'),name)
const clay={name:'Clay',values:{type:'material',material_file:'Celadon.material.json',material_params:'{"metallic":0.39}'}}
const pot={name:'Pot',values:{type:'sphere',material:'Clay'}}
const lens={name:'Lens',values:{type:'camera'}}
const lamp={name:'Sun',values:{type:'sun',color:[.25,.5,1],intensity:2}}
const nodes=[clay,pot,lens,lamp]
const view={path:'assets/Stage.tnm',nodes}
const data=authoredSurface(view,pot,path=>{assert.equal(path,name);return original})
assert.equal(seedProperty(data,'metallic'),.39)
assert.equal(seedProperty(data,'color.b'),original.color?.[2]??1)
assert.equal(seedProperty(data,'roughness'),original.roughness??1)
assert.equal(seedProperty({color:[.5,.1,.3]},'tint.b'),.3)
assert.equal(seedProperty({},'ior'),1.5)
assert.deepEqual(seedProperty({},'color'),[.6,.6,.6])
assert.deepEqual(seedProperty(lamp.values,'light'),[.5,1,2])
const select=availableProperties(nodes,[['Clay','emission.r',[]],['Pot','tint',[]]])
assert.deepEqual(select(lamp).map(([k])=>k),['light'])
assert.deepEqual(select(lens),[])
const available=select(pot).map(([k])=>k)
assert(available.includes('emission.b')&&available.includes('ior'))
for(const unavailable of ['emission','emission.r','tint','tint.r','light'])assert(!available.includes(unavailable))
assert.deepEqual(select(pot),select(clay))
for(const [channel,[,min,max]] of Object.entries(channels)){
    const g={version:1,duration:1}
    createLane(g,'properties',0,{node:'Pot',values:data},channel)
    assert.deepEqual(decode(encode(g)),g)
    const lane=lanes(g).find(row=>row.kind==='properties')
    const spec=fields(lane)[1]
    const vector=['emission','color','light','tint'].includes(channel)
    assert.equal(spec[1],vector?'vec':'number')
    for(const x of [min,max]){lane.rows[0][1]=vector?[x,x,x]:x;validate(g)}
    for(const x of [min-1,max+1]){
        lane.rows[0][1]=vector?[0,x,0]:x
        assert.throws(()=>validate(g))
    }
}
const make=(a,b)=>({version:1,duration:1,properties:[['Pot',a,[[0,[0,0,0],'linear']]],['Pot',b,[[0,0,'smooth']]]]})
assert.throws(()=>validate(make('tint','tint.b')),/通道重复/)
validate(make('color','tint.g'))

/** Named constants expose a vector or disjoint axes even when two objects share a source. */
const choose=availableProperties(nodes,[['Pot','node.Glaze.b',[]],['Clay','node.Gold.rgb',[]]])
const permitted=choose(clay,data).map(([k])=>k)
assert.deepEqual(choose(clay,data),choose(pot,data))
for(const field of ['node.Glaze.r','node.Glaze.g','node.Rough'])assert(permitted.includes(field))
for(const field of ['node.Glaze.rgb','node.Glaze.b','node.Gold.r','node.Gold.rgb'])assert(!permitted.includes(field))
for(const [field,value] of [['node.Glaze.r',.045],['node.Gold.rgb',[.93,.554,.185]],['node.Rough',.4]]){
    const film={version:1,duration:1}
    createLane(film,'properties',0,{node:'Pot',values:data},field)
    assert.deepEqual(decode(encode(film)),film)
    const lane=lanes(film).find(row=>row.kind==='properties')
    assert.deepEqual(lane.rows[0][1],value)
    assert.deepEqual(fields(lane)[1].slice(1),[Array.isArray(value)?'vec':'number',-1024,1024])
    for(const x of [-1024,1024]){lane.rows[0][1]=Array.isArray(value)?[x,x,x]:x;validate(film)}
    for(const x of [-1025,1025]){lane.rows[0][1]=Array.isArray(value)?[0,x,0]:x;assert.throws(()=>validate(film))}
}
for(const key of ['node.Bad','node.UV','node.Glaze','node.Rough.g','node.Rough.rgb'])
    assert.throws(()=>seedProperty(data,key))
for(const key of ['node.','node.Glaze.a','node.Bad.rr','node.5','node.Glaze.r.rgb','node.'+'a'.repeat(65)])
    assert.throws(()=>validate(make('node.Glaze.rgb',key)))
assert.throws(()=>validate(make('node.Glaze.rgb','node.Glaze.r')),/通道重复/)
validate(make('node.Glaze.rgb','node.Rough'))

/** A switch owns the mesh binding. The source declarations can still have live parameters. */
const movie={version:1,duration:3}
assert.deepEqual(variantTargets(nodes,movie),[pot])
createLane(movie,'variants',0,{node:'Pot'})
assert.deepEqual(movie.variants,[['Pot',[[0,'']]]])
assert.deepEqual(variantTargets(nodes,movie),[])
assert.deepEqual(availableProperties(nodes,[],movie.variants)(pot),[])
assert(availableProperties(nodes,[],movie.variants)(clay).length)
assert.deepEqual(materialOptions(nodes,'Clay').map(([key])=>key),['','Clay'])
assert.deepEqual(materialOptions(nodes,'Unloaded').at(-1)[0],'Unloaded')
const move=lanes(movie).find(row=>row.kind==='variants')
plus(movie,move,1,{})
move.rows[1][1]='Clay'
plus(movie,move,2,{})
assert.deepEqual(move.rows,[[0,''],[1,'Clay'],[2,'Clay']])
assert.deepEqual(decode(encode(movie)),movie)
const curve=['roughness',[[0,.5,'smooth']]]
validate({...movie,properties:[['Clay',...curve]]})
assert.throws(()=>validate({...movie,properties:[['Pot',...curve]]}))
for(const bad of [[[1,'Clay']],[[0,''],[0,'Clay']],[[0,null]],[[0,'bad.name']],[[0,'x','smooth']]])
    assert.throws(()=>validate({...movie,variants:[['Pot',bad]]}))
remove(movie,move,0)
assert.deepEqual(move.rows,[[0,'Clay'],[2,'Clay']])
