import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

/** Compare the offline editor's actual solver with the shared native implementation. */
const [app,folder]=process.argv.slice(2)
const root=resolve(folder)
const {runtime}=await import(pathToFileURL(join(root,'stage-runtime.js')).href)
const wasm=await WebAssembly.compile(await readFile(join(root,'viewport.wasm')))
const source=new URL('../../samples/library/physics/Gantry.physics.json',import.meta.url)
const text=await readFile(source,'utf8')
const data={physics:true,path:'',text,frames:121,body:'Load',impulse:[2,0,0]}
const result=runtime(wasm,new Map(),data).result
const desktop=JSON.parse(execFileSync(app,['physics',fileURLToPath(source),'--frames','121','--json',
    '--impulse','Load','2','0','0'],{maxBuffer:8<<20}))
assert.equal(result.backend,1)
assert.equal(result.frames.length,121)
let peak=0
for(const [i,sample] of result.frames.entries()){
    assert.equal(sample.tick,i*6)
    for(const group of ['bodies','joints']){
        const values=sample[group],expected=desktop.frames[i][group]
        assert.equal(values.length,group==='bodies'?56:12)
        for(let j=0;j<values.length;j++)peak=Math.max(peak,Math.abs(values[j]-expected[j]))
    }
}
assert.throws(()=>runtime(wasm,new Map(),{...data,body:'Floor'}),/dynamic body/)
assert.throws(()=>runtime(wasm,new Map(),{...data,text:'{}'}),/invalid physics/)
console.log('Gantry offline solver, 121 frames, peak difference',peak)
assert(peak<1e-5)

const physics=JSON.parse(await readFile(new URL('../../templates/motion/Courier.physics.json',import.meta.url)))
const glb=await readFile(new URL('../../samples/library/characters/Courier_L2.glb',import.meta.url))
const path='assets/Courier.glb'
const files=new Map([[path,glb]])
const current=runtime(wasm,new Map(),{physics:true,path:'',text:JSON.stringify(physics),frames:9})
const poses=current.result.frames[3].bodies
const preview=job=>runtime(wasm,files,{model:true,path,shape:'square',width:320,motion:JSON.stringify(job)})
const camera={pos:[1,1.2,4],target:[0,.7,0],fov:42}
for(const job of [{physics,poses,camera,time:.9},{physics,time:.9}]){
    const frame=preview(job).result
    assert.equal(frame.motion.tick,108)
    assert.equal(frame.motion.mapped,15)
    assert.equal(frame.model.width,240)
    if(job.camera){
        const lens=frame.model.camera
        assert.equal(lens.fov,camera.fov)
        for(const [name,input] of [['eye',camera.pos],['target',camera.target]])
            assert(input.every((v,i)=>Math.abs(lens[name][i]-v)<1e-7))
    }
}
assert.throws(()=>preview({physics,poses:poses.slice(1)}),/invalid preview transforms/)
assert.throws(()=>preview({physics,weight:2}),/invalid puppet preview/)
console.log('Courier offline shared solver, skinning and invalid preview tests OK')
