import {verifyRules} from './scatter_rules.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {readTerrain,encodeTerrain} from '../../editor/ide/web/land-data.js'
import {rawBytes,importBytes} from '../../editor/ide/web/land-files.js'
import {raster,decode,position,resize} from '../../editor/ide/web/land-grid.js'
import {island} from '../../editor/ide/web/land-seed.js'
import {scatter} from '../../editor/ide/web/land-scatter.js'
import {cellSurface} from '../../editor/ide/web/land-surface.js'
import {geometry,stride} from '../../editor/ide/web/land-mesh.js'
import {stroke} from '../../editor/ide/web/land-brush.js'

const [dir,level,file,app]=process.argv.slice(2)
const read=f=>readFileSync(f,'utf8')
const json=f=>JSON.parse(read(join(dir,f)))
const terrain=read(file),d=readTerrain(terrain),g=raster(d)
const near=(x,y)=>assert(Math.abs(x-y)<1e-9,x+' vs '+y)
const ref=json('sample.json'),items=scatter(d,g)
const here=position(g,0,0)
near(here.height,ref.sample.height)
near(here.density,ref.sample.density)
here.normal.forEach((x,i)=>near(x,ref.sample.normal[i]))
assert.equal(items.length,ref.instances.length)
assert(items.length>150)
for(const [i,item] of items.entries()){
    assert.equal(item.layer,ref.instances[i].layer)
    item.matrix.forEach((x,k)=>near(x,ref.instances[i].matrix[k]))
}
verifyRules(dir,app,d)
const view=geometry(d,g,items)
assert(view.vertices.every(Number.isFinite))
assert.equal(view.indices.length%3,0)
assert(view.indices.every(i=>i<view.vertices.length/stride))

/** The sample must remain reproducible even after defaults are added to the schema. */
assert.deepEqual(readTerrain(encodeTerrain(island())),d)
for(const patch of [{cells:17},{heights:['xyz']},{trails:[null]},{unknown:1},
    {scatter:[{...d.scatter[0],seed:0}]},{scatter:[{...d.scatter[0],collider:'unknown'}]},
    {scatter:[{...d.scatter[0],style:'rock',collider:'trunk'}]},{scatter:[d.scatter[0],d.scatter[0]]}]){
    assert.throws(()=>readTerrain(JSON.stringify({...d,...patch})))
}
for(const kind of ['heights','density','paint']){
    const bytes=rawBytes(d,kind),draft=structuredClone(d)
    delete draft[kind]
    const offset=new Uint8Array(bytes.length+3)
    offset.set(bytes,1)
    importBytes(draft,kind,offset.subarray(1,bytes.length+1))
    assert.deepEqual(rawBytes(draft,kind),bytes)
    assert.throws(()=>importBytes(draft,kind,bytes.subarray(1)))
}

/** Use an independently calculated reference for linear material layers. */
{
    const full=Array(9).fill('ff'.repeat(9))
    const lower={name:'赤土',color:[.4,.1,0],roughness:.9,mask:full}
    const hidden={name:'雾',color:[1,0,1],visible:false,mask:full}
    const upper={name:'釉面',color:[0,.5,.6],opacity:.25,metallic:.8,roughness:.1,mask:full}
    const design=layers=>readTerrain(JSON.stringify({version:1,cells:8,surface:{layers}}))
    const stack=design([lower,hidden,upper]),base=decode(stack)
    const top=cellSurface(stack,raster(stack),7,7)
    ;[.3,.2,.15,.7,.2].forEach((v,i)=>near(v,top[i]))
    const brush={tool:'paint',layer:'釉面',power:1,value:0,radius:4,softness:1}
    const dab=stroke(stack,base,brush,[0,0,0])
    assert.equal(dab.grid.layers[2][40],0)
    assert(base.layers.every(mask=>mask.every(v=>v===255)))
    dab.commit(stack)
    assert.equal(stack.surface.layers[2].mask[4].slice(8,10),'00')
    assert.equal(stack.paint,undefined)
    assert.throws(()=>stroke(stack,base,{...brush,layer:'雾'},[0,0,0]))
    assert.throws(()=>stroke(stack,base,{...brush,layer:'不存在'},[0,0,0]))
    const bytes=rawBytes(stack,'layer-3')
    const copy=structuredClone(stack)
    delete copy.surface.layers[2].mask
    importBytes(copy,'layer-3',bytes)
    assert.deepEqual(copy,stack)
    assert.throws(()=>importBytes(copy,'layer-4',bytes))
    assert.throws(()=>rawBytes(copy,'layers'))
    const before=encodeTerrain(stack)
    resize(stack,16)
    const refined=decode(stack)
    assert.equal(refined.layers[2][144],0)
    assert(refined.layers[2][145]>0&&refined.layers[2][145]<255)
    resize(stack,8)
    assert.equal(encodeTerrain(stack),before)
    for(const invalid of [[lower,lower],[lower,hidden,upper,lower],[{...lower,roughness:1.01}],
        [{...upper,mask:full.slice(1)}],[{...upper,name:''}],[{...upper,visible:1}],[{...upper,foo:true}]])
        assert.throws(()=>design(invalid))
}

/** Pointer event frequency must not change a straight brush stroke. */
function drag(tool,n){
    const brush={tool,radius:1.9,power:.5,softness:.7,value:111}
    const dab=stroke(d,decode(d),brush,[-10,0,6])
    for(let i=1;i<=n;i++)dab.move([-10+20*i/n,0,6])
    const draft=structuredClone(d)
    dab.commit(draft)
    return encodeTerrain(draft)
}
for(const tool of ['raise','lower','level','smooth','noise','paint','density']){
    const one=drag(tool,1)
    assert(one!==encodeTerrain(d))
    for(const n of [100,1000])assert(drag(tool,n)===one,tool+' at '+n)
}

/** Bake the in-memory asset without giving the Wasm module a filesystem. */
let reply
globalThis.self={postMessage:message=>{reply=message}}
await import('../../editor/navigation/worker.js')
function solve(mesh,query,wasm){
    reply=undefined
    self.onmessage({data:{id:1,mesh,query,wasm}})
    if(reply.error)throw Error(reply.error)
    return reply.result
}
const options={bake:'Beacon.tnm',floor:'Island',cell:.5,radius:.125,slope:46,height:1.9,terrain}
const mesh=solve(read(level),options,read(join(dir,'solver.b64')))
assert.deepEqual(mesh,json('Coast.tnav'))
assert(mesh.points.every(p=>p[1]>d.water.height))
assert(mesh.faces.length>4000)
for(const [query,result] of json('routes.json')){
    assert.deepEqual(solve(mesh,query),result)
    if(result.status==='found')assert(result.distance>35&&result.distance<46)
}
const decorative=structuredClone(d)
for(const layer of decorative.scatter)layer.collider='none'
const empty=solve(read(level),{...options,terrain:encodeTerrain(decorative)})
assert(empty.faces.length>mesh.faces.length)
assert(solve(empty,json('routes.json')[0][0]).distance<json('routes.json')[0][1].distance)
const gentle=solve(read(level),{...options,slope:14})
assert(gentle.faces.length>0&&gentle.faces.length<mesh.faces.length)
const submerged=JSON.stringify({...d,water:{...d.water,height:4}})
assert.throws(()=>solve(read(level),{...options,terrain:submerged}),/no walkable/)
assert.throws(()=>solve(read(level),{...options,cell:.01}))
/** Preserve the source triangle diagonal when a nonuniform, mirrored parent rotates it. */
const ramp={version:1,cells:8,span:8,relief:8,heights:Array.from({length:9},(_,z)=>
    Array.from({length:9},(_,x)=>(32768+512*x+256*z+64*x*z).toString(16)).join(''))}
const draft=raster(readTerrain(JSON.stringify(ramp)))
const angled='level Beacon { entity Island { type=terrain; src="A.terrain.json"; '+
    'pos=10,4,20; rot=0,90,0; size=-2,1.5,1; } }'
const mini={bake:'Beacon.tnm',floor:'Island',cell:1,radius:0,terrain:JSON.stringify(ramp)}
const {points,faces}=solve(angled,mini)
assert.equal(faces.length,512)
assert.equal(points.length,289)
for(const [x,y,z] of points)near(y,4+position(draft,(z-20)*.5,x-10).height*1.5)
assert.throws(()=>solve(angled,{...mini,slope:0}),/no walkable/)
assert.throws(()=>solve(angled.replace('0,90,0','5,0,0'),mini),/upright/)
assert.throws(()=>solve(angled,{...mini,space:'xz'}),/xyz/)
assert.throws(()=>solve(angled,{...mini,height:0}))
assert.throws(()=>solve(angled,{...mini,radius:6}),/no walkable/)
assert.throws(()=>solve(angled,{...mini,terrain:''}),/read terrain/)
console.log(items.length,'placements,',mesh.points.length,'vertices,',mesh.faces.length,'faces and routes agree')
