import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {sourcePlan,sourceCode,sourceCost} from '../../editor/ide/web/grid-sources.js'

const [bid,engine,lib,folder]=process.argv.slice(2)
const data=JSON.parse(readFileSync(join(folder,'0.tnw')))
const rows=data.regions.slice(0,6).map(row=>({z:0,...row,files:[]}))
const manifest=join(folder,'immediate.tnw'),example=join(folder,'example.bid')
writeFileSync(manifest,JSON.stringify({...data,regions:rows}))
const coords=(i,j)=>({
    x:(i*3+j*17)%65-7+.02,z:(i+j)%5-2,vx:(i+j*7)%9-4,vz:(i+j*3)%5-2,
    priority:(i+j*5)%7,activate:(i+j)%3===0
})
const observers=Array.from({length:16},(_,j)=>coords(6,j))
const helper=sourceCode(observers)
writeFileSync(example,helper+`
private var w=import("engine.assets.regions").World();
private var report(result) => {
    print("PLAN {num} {num} {num} {num} {num}\\n",result,w.requested,w.predicted,w.current,w.metric(26));
}
var main() => {
    if (!w.open(import("std.process").arg(1))) return 1;
    w=queue_sources(w);
    const initial=w.stream();
    report(initial);
    for (i in 0..192) {
        const count=1+(i*7)%16;
        for (j in 0..count) {
            const x=double((i*3+j*17)%65-7)+0.02;
            const z=double((i+j)%5-2);
            const vx=double((i+j*7)%9-4);
            const vz=double((i+j*3)%5-2);
            if (!w.source(x,z,vx,vz,(i+j*5)%7,(i+j)%3==0)) return 2;
        }
        report(w.stream());
    }
    w.close();
    return 0;
}
`)
const actual=execFileSync(bid,['run','-O2','--root',engine,'--link',lib,example,'--',manifest],
    {encoding:'utf8',timeout:115000}).split(/\r?\n/).filter(s=>s.startsWith('PLAN '))
let prior=-1
const expected=[]
function verify(sources){
    const {focus,lead,queue}=sourcePlan(rows,sources,2,prior)
    if(focus>=0)prior=focus
    expected.push(['PLAN',+(focus>=0),focus,lead,prior,queue.length].join(' '))
}
verify(observers)
for(let i=0;i<192;i++)verify(Array.from({length:1+(i*7)%16},(_,j)=>coords(i,j)))
assert.equal(actual.length,expected.length)
for(const [i,line] of expected.entries())assert.equal(actual[i],line,`step ${i}: ${actual[i]} != ${line}`)
assert.deepEqual(sourceCost(data.regions,[0,1,3,5],key=>key==='e.bin'?null:key==='b.bin'?65537:16),
    {files:3,total:65553,blocks:3,missing:1})
console.log('Exported observer helper and 192 JS/Bid scheduling steps matched')
