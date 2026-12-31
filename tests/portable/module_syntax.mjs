import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {transforms} from './live_transform.mjs'
import {SourceTextModule} from 'node:vm'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../../',import.meta.url))
const modules=new Map()
function scan(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
        if(entry.name.startsWith('.')||entry.name==='node_modules')continue
        const path=join(dir,entry.name)
        if(entry.isDirectory())scan(path)
        else if(/\.m?js$/.test(path)){
            try{
                const source=readFileSync(path,'utf8')
                modules.set(path,new SourceTextModule(source,{identifier:path}))
            }catch(error){
                throw Error(path+' · '+error.message,{cause:error})
            }
        }
    }
}
for(const dir of ['editor','portable','tools','tests'])scan(join(root,dir))

const workbench=join(root,'editor/ide/web/')
for(const name of ['axes.js','axis-math.js','fields.js'])
    modules.set(join(workbench,name),modules.get(join(root,'editor',name)))
modules.set(join(workbench,'motion-rules.js'),modules.get(join(root,'editor/motion/rules.js')))

/** Link every workbench module, including lazy imports that a cold editor never opens. */
for(const [path,module] of modules){
    if(!path.startsWith(workbench)||module.status!=='unlinked')continue
    await module.link((specifier,ref)=>{
        const target=modules.get(join(dirname(ref.identifier),specifier))
        if(!target)throw Error(ref.identifier+' imports '+specifier)
        return target
    })
}
await transforms(modules.get(join(workbench,'live-transform.js')))
/** GPU validation errors must never replace an earlier render failure. */
async function scopes(source){
    await source.link(()=>{throw Error('Unexpected dependency in still.js')})
    await source.evaluate()
    const {gpuChecked}=source.namespace
    const stack=[],pops=[],answers=[]
    const device={
        pushErrorScope:kind=>stack.push(kind),
        popErrorScope:()=>{
            pops.push(stack.pop())
            const answer=answers.shift()
            if(answer instanceof Error)throw answer
            return Promise.resolve(answer)
        },
    }
    const primary=Error('first failure')
    answers.push(Error('device lost'),{message:'bad buffer'})
    await assert.rejects(gpuChecked(device,()=>{throw primary}),e=>e===primary)
    answers.push({message:'oom'},null)
    await assert.rejects(gpuChecked(device,async()=>42),/oom/)
    answers.push(null,{message:'validation'})
    await assert.rejects(gpuChecked(device,()=>42),/validation/)
    assert.equal(await gpuChecked(device,async()=>gpuChecked(device,()=>7)),7)
    assert.deepEqual(pops,Array(5).fill(['out-of-memory','validation']).flat())
    assert.deepEqual(stack,[])
}
await scopes(modules.get(join(root,'portable/web/still.js')))
console.log('Parsed',modules.size,'JavaScript files and linked the workbench')
