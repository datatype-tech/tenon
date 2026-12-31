import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

/** Cross-check the actual WebAssembly editor and CLI on moving, bouncing and expiring particles. */
const [app,folder]=process.argv.slice(2)
const root=resolve(folder)
const {runtime}=await import(pathToFileURL(join(root,'stage-runtime.js')).href)
const wasm=await WebAssembly.compile(await readFile(join(root,'viewport.wasm')))
const source=new URL('../../samples/library/effects/Arc.tnfx',import.meta.url)
const frames=97,text=await readFile(source,'utf8')
const data={path:'',effect:true,frames,text}
const result=runtime(wasm,new Map(),data).result
const desktop=JSON.parse(execFileSync(app,['effects',fileURLToPath(source),'--frames',String(frames),'--json'],
    {maxBuffer:8<<20}))
assert.equal(result.frames.length,frames)
assert.equal(result.stride,desktop.stride)
let rows=0,peak=0
for(const [i,sample] of result.frames.entries()){
    const actual=sample.data,expected=desktop.frames[i]
    assert.equal(sample.tick,expected.tick)
    assert.equal(sample.dropped,expected.dropped)
    assert.equal(actual.length,expected.data.length)
    assert.equal(actual.length%14,0)
    rows+=actual.length/14
    for(let j=0;j<actual.length;j++){
        if(j%14<2)assert.equal(actual[j],expected.data[j])
        peak=Math.max(peak,Math.abs(actual[j]-expected.data[j]))
    }
}
assert(rows>8000)
assert(peak<1e-6,'unexpected drift '+peak)
assert.throws(()=>runtime(wasm,new Map(),{...data,text:'{"version":7}'}),/invalid effect/)
console.log('Editor effects,',rows,'particle samples, peak difference',peak)
