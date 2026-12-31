import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

/** Compare submitted world transforms and the solver's own diagnostics using the offline editor. */
const [app,folder]=process.argv.slice(2)
const root=resolve(folder)
const {runtime}=await import(pathToFileURL(join(root,'stage-runtime.js')).href)
const wasm=await WebAssembly.compile(await readFile(join(root,'viewport.wasm')))
const actor=fileURLToPath(new URL('../../samples/library/characters/Courier_L2.glb',import.meta.url))
const rig=JSON.parse(await readFile(new URL('../../templates/motion/Balance.rig.json',import.meta.url)))
const path='assets/'+rig.model
const files=new Map([[path,await readFile(actor)]])
const preview=job=>runtime(wasm,files,{model:true,path,shape:'square',width:320,motion:JSON.stringify(job)}).result.motion
const dir=await mkdtemp(join(tmpdir(),'tenon-ik-'))
let gap=0
try{
    for(const time of [0,.36,.9,1.16,1.8]){
        const job={rig,time}
        const offline=preview(job)
        const pose=join(dir,'pose.json')
        await writeFile(pose,JSON.stringify(job))
        const output=execFileSync(app,['render','--scene',actor,'--headless','--backend','cpu','--quality','live',
            '--tone','filmic','--width','240','--height','240','--motion-pose',pose,'-o',join(dir,'image.png')],
            {encoding:'utf8',timeout:15000})
        const prefix='Tenon pose | '
        const live=JSON.parse(output.split('\n').find(s=>s.startsWith(prefix)).slice(prefix.length))
        assert.equal(offline.body.iterations,live.body.iterations)
        assert.equal(offline.nodes.length,52)
        for(const k of ['peak','shift'])gap=Math.max(gap,Math.abs(live.body[k]-offline.body[k]))
        let peak=0
        for(const h of offline.hints)
            peak=Math.max(peak,Math.hypot(...offline.nodes[h.bone].position.map((x,i)=>x-h.target[i])))
        assert(Math.abs(peak-offline.body.peak)<1e-8&&peak<rig.body.tolerance)
        for(const [i,node] of offline.nodes.entries()){
            assert.equal(node.name,live.nodes[i].name)
            for(const [k,x] of node.position.entries())gap=Math.max(gap,Math.abs(live.nodes[i].position[k]-x))
        }
    }
    assert(gap<1e-7)
    const copy=structuredClone(rig)
    copy.controls[1].bone='HandL'
    assert.throws(()=>preview({rig:copy}),/unique descendant/)
    console.log('Courier 4-pin IK, five offline frames, 52 joints, native comparison peak',gap)
}finally{
    await rm(dir,{recursive:true,force:true})
}
