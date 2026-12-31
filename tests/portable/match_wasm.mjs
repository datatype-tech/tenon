import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {makeRunner} from './match_actor.mjs'

/** The offline viewport builds its own index. Compare its search, trajectory and skinning with native. */
const [app,folder]=process.argv.slice(2)
const root=resolve(folder)
const {runtime}=await import(pathToFileURL(join(root,'stage-runtime.js')).href)
const wasm=await WebAssembly.compile(await readFile(join(root,'viewport.wasm')))
const actor=fileURLToPath(new URL('../../samples/library/characters/Courier_L2.glb',import.meta.url))
const match=JSON.parse(await readFile(new URL('../../templates/motion/Courier.match.json',import.meta.url)))
match.plant.sole={toe:.16,heel:.07,width:.1}
match.clips.push({name:'Turn',clip:'Walk',velocity:[0,1.6],turn:90})
const path='assets/'+match.model
const files=new Map([[path,await readFile(actor)]])
const dir=await mkdtemp(join(tmpdir(),'tenon-match-'))
let gap=0,poses=0
function compare(a,b){
    if(typeof a==='number'){
        assert(Number.isFinite(b))
        gap=Math.max(gap,Math.abs(a-b))
    }else if(typeof a==='object'&&a){
        assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort())
        for(const key of Object.keys(a))compare(a[key],b[key])
    }else assert.equal(a,b)
}
try{
    const steps=[]
    const runner=await makeRunner(dir)
    const other='assets/'+runner.doc.model
    files.set(other,runner.buffer)
    const secondary={...match,model:'../Courier.glb',rate:35,clips:[{clip:'Run',velocity:[0,7.2]}]}
    const links=[{name:'冲刺',source:'sprint/actions.match.json'}]
    for(const [repeat,z,turn,expected,scope,library,surface] of [[36,1.6,0,'Walk'],[4,4.2,0,'Run'],[20,4.2,0,'Run'],
        [36,1.6,90,'Turn'],[36,0,0,'Idle'],[16,7.2,0,'Run','*','冲刺'],
        [12,7.2,0,'Run','',''],[7,0,0,'Run','冲刺','冲刺'],[12,0,0,'Idle','*',''],
        [34,0,0,'Idle','*','',{id:2,height:.025,slopeX:.08,slopeZ:-.03,x:.04,turn:4}],
        [12,0,0,'Idle','*','',{id:3,height:.08}],[3,0,0,'Idle','*','',{id:-1}],
        [24,0,0,'Idle','*','',{id:4,heights:[0,.06,.06,0,0]}],
        [15,0,0,'Idle','*','',{id:5,x:.04,turn:-3,heights:[.01,-2,.05,0,.01]}],
        [36,0,0,'Idle','*','',{id:6,heights:[0,.04,.06,.06,-2,0]}],
        [30,0,0,'Idle','*','',{id:7,heights:[0,.02,.02,0,0]}],
        [8,6,0,'疾跑','Runner','Runner'],[36,6,0,'疾跑','Runner','Runner'],[8,0,0,'Idle','','']]){
        if(scope==='Runner'&&links.length===1)links.push(runner.link)
        if(surface?.id===7){
            steps.length=0
            match.plant.sole={}
            match.plant.toes=[{foot:'FootL',joint:'ToeL'},{foot:'FootR',joint:'ToeR',limit:10}]
        }
        if(surface?.id===6){
            steps.length=0
            match.plant.sole={points:[[-.05,-.07],[-.06,.12],[-.03,.17],[.03,.17],[.06,.12],[.05,-.07]]}
        }
        steps.push({repeat,z,turn,dt:1/60,library:scope,surface})
        const camera=surface?.heights?{pos:[.56,.43,.8],target:[0,.07,.08],fov:43}:undefined
        const paired=links.length===2
        const matchSources=paired?[other]:[]
        const motion=JSON.stringify(scope===undefined?{match,steps}:{match:{...match,libraries:links},
            libraries:paired?[secondary,runner.doc]:[secondary],steps,camera})
        const job={model:true,path,shape:'square',width:320,motion}
        if(paired)assert.throws(()=>runtime(wasm,files,job),/expected a source model/)
        const view=runtime(wasm,files,{...job,matchSources}).result
        const offline=view.motion
        if(camera){
            compare(camera.pos,view.model.camera.eye)
            compare(camera.target,view.model.camera.target)
            compare(camera.fov,view.model.camera.fov)
        }
        const file=join(dir,'input.json')
        await writeFile(file,motion)
        const output=execFileSync(app,['render','--scene',actor,'--headless','--backend','cpu','--quality','live',
            '--tone','filmic','--width','240','--height','240','--motion-pose',file,
            ...paired?['--match-source',runner.file]:[],'-o',join(dir,'pose.png')],
            {encoding:'utf8',timeout:20000})
        const prefix='Tenon pose | '
        const native=JSON.parse(output.split('\n').find(s=>s.startsWith(prefix)).slice(prefix.length))
        assert.equal(native.state,expected)
        assert.equal(native.library,library||"")
        assert.equal(native.retargeted,library==='Runner')
        assert.equal(native.bakedClips,paired?1:0)
        if(paired)assert(native.bakedBytes>0)
        if(surface){
            assert(native.plant.feet.every(f=>f.surface===surface.id))
            if(surface.id===7){
                const [left,right]=native.plant.feet
                assert(Math.abs(left.bend-27.81253)<1e-4&&Math.abs(right.bend-10)<1e-5)
                assert(Math.abs(left.bendTarget-left.bend)<1e-5&&Math.abs(right.bendTarget-right.bend)<1e-5)
            }
            assert(native.plant.feet.every(f=>f.locked===(surface.id>0)))
            if(surface.heights)for(const {probes} of native.plant.feet){
                assert.deepEqual(probes.map(p=>p[3]),surface.heights)
                assert(probes.every(([,y,,h])=>y>=h-.00001))
            }
        }
        compare(native,offline)
        poses+=native.nodes.length
    }
    console.log('Motion matching native/wasm | joints',poses,'| peak drift',gap)
    assert(gap<1e-6)
}finally{await rm(dir,{recursive:true,force:true})}
