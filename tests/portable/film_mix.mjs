/** Cross-check editor export blocks against decoded engine PCM at non-frame-aligned boundaries. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {wave} from '../../editor/ide/web/audio-data.js'
import {mixBlocks,score,automate} from '../../editor/ide/web/film-mix.js'
import {createLane,scale} from '../../editor/ide/web/timeline-keys.js'
import {audioIssue} from '../../editor/ide/web/timeline-length.js'
import {validate,lanes} from '../../editor/ide/web/timeline-format.js'

const rows=[
    ['music',[[0,.9,'step'],[.045,.7,'linear'],[.09,.5,'smooth']]],
    ['effects',[[0,.8,'linear'],[.021,.25,'step']]],
    ['ambience',[[0,.4,'linear'],[.095,.7,'bezier',[.3,.01,.6,.95]]]],
    ['dialogue',[[0,.15,'step'],[.033,.8,'linear']]],
    ['master',[[0,1,'cubic'],[.04,.8,'cubic'],[.12,.35,'cubic']]]
]
const doc=validate({
    version:1,duration:.125,mix:rows,
    speech:[[.01,'a.wav',0,1],[.081,'b.wav',0,.75]],
    music:[[0,'b.wav',.12,.003,.7,.018,.022,true]],
    effects:[[.01,'a.wav',.09,0,1,0,0,false],[.09,'b.wav',.125,0,1,0,0,true]],
    ambience:[[.013,'a.wav',.11,0,1,0,0,true]]
})
assert.equal(lanes(doc).filter(l=>l.kind==='mix').length,5)
let probes=0
assert.equal(await audioIssue(doc,path=>{probes++;return path==='a.wav'?1061/48000:819/48000}),null)
assert.equal(probes,2)
const issues=async(g,t)=>audioIssue(g,()=>t)
const lines={speech:[[0,'s.wav',0,1],[.5,'s.wav',0,0]],duration:1}
assert.equal(await issues(lines,.5),null)
assert.match((await issues(lines,.5+1/48000)).message,/重叠/)
assert.equal((await issues({...lines,duration:.8},.5)).index,1)
assert.match((await issues({duration:610,speech:[[0,'s.wav'],[301,'s.wav']]},150.1)).message,/300/)
assert.match((await issues({music:doc.music},.003)).message,/偏移/)
assert.match((await issues({ambience:doc.ambience},NaN)).message,/时长/)
assert.equal((await audioIssue(doc,async()=>{throw Error('missing')})).path,'a.wav')
await assert.rejects(audioIssue(doc,async()=>{throw new DOMException('cancel','AbortError')}),/cancel/)
const edits={version:1,duration:5}
for(const k of ['music','effects','ambience'])createLane(edits,k,1,{sound:'a.wav'})
createLane(edits,'mix',1,{},'master')
edits.music[0][5]=.2
scale(edits,10)
assert.deepEqual(validate(edits).music[0],[2,'a.wav',5,0,1,.4,0,false])
for(const change of [
    {mix:[rows[0],rows[0]]},{mix:[['x',rows[0][1]]]},{mix:[['master',[[0,2,'linear']]]]},
    {music:[...doc.music,...doc.music]},{effects:[[0,'../a.wav',.1,0,1,0,0,false]]},
    {ambience:[[0,'a.wav',.1,0,1,.1,.1,true]]},
    {processors:[['duck',0,'dialogue',-20,2,1,8]]},
    ...['master','music','speech','dialogues',2,null].map(key=>({
        inserts:[['music',[['duck',0,key,-30,4,20,120]]]]
    })),
    ...[null,{},['music'],[['music',[]]],[['music',[['gain',1,0]]]],
        [['master',[['gain',0,1]]]],[['speech',[['gain',0,0]]]],[['alien',[['gain',0,0]]]],
        [['effects',[['pan',0,1]]],['effects',[['pan',0,-1]]]]].map(inserts=>({inserts}))
])assert.throws(()=>validate({...doc,...change}))

const scheduled=[]
const mark=(v,t)=>scheduled.push([v,t])
const param={setValueAtTime:mark,linearRampToValueAtTime:mark}
automate(param,score(doc).tracks.find(t=>t.bus==='effects').curve,2,.015)
assert.deepEqual(scheduled,[[.8,2.015],[.25,2.021]])

let compared=0
const folder=mkdtempSync(join(tmpdir(),'tenon audio '))
try{
    const clips={}
    for(const [name,n] of [['a.wav',1061],['b.wav',819]]){
        const samples=[new Float32Array(n),new Float32Array(n)]
        for(let i=0;i<n;i++){
            samples[0][i]=((i%20)-10)/64
            samples[1][i]=((i%29)-14)/64
        }
        writeFileSync(join(folder,name),new Uint8Array(wave(samples)))
        clips[name]={length:n,numberOfChannels:2,getChannelData:i=>samples[i]}
    }
    const full=[['highpass',0,120,.64],['lowpass',1,8700,.83],['peak',2,940,1.35,7],
        ['gain',3,8],['compressor',4,-14,4,.8,54],['delay',5,8.375,.47,.62],
        ['width',6,1.45],['pan',7,-.3],['drive',8,8],['blend',2,9,.64],['ceiling',10,-7]]
    const buses=[['dialogue',[['pan',0,.6],['delay',1,9,.25,.45]]],['music',full],
        ['effects',[['highpass',0,1600,.7],['compressor',1,-39,12,1,200]]],
        ['ambience',[['gain',0,18],['width',1,1.8],['delay',2,11.5,.24,.4]]]]
    const keyed=[['music',[['duck',0,'dialogue',-40,8,.3,10],['duck',1,'effects',-30,4,1,50]]],
        ['dialogue',[['duck',0,'music',-25,2,5,20],['gain',1,-12]]],
        ['effects',[['pan',0,-1],['delay',1,2,.08,.9]]]]
    const configs=[[null,null],[[['delay',0,20,.8,1]],null],[full,null],[null,buses],[full,buses],
        [[['gain',0,-18]],[['effects',[['gain',0,18]]]]],[null,keyed],[full,[...keyed].reverse()],
        [null,[['effects',[['duck',0,'ambience',-37,5,3,90]]]]]]
    for(const [test,[processors,inserts]] of configs.entries()){
        if(processors)doc.processors=processors
        else delete doc.processors
        if(inserts)doc.inserts=inserts
        else delete doc.inserts
        writeFileSync(join(folder,'edit.film.json'),JSON.stringify(validate(doc)))
        for(const start of [0,.01925,.0521]){
            const frames=6000
            const target=join(folder,'mix-'+test+'-'+start+'.wav')
            execFileSync(resolve(process.argv[2]),['render','--timeline','edit.film.json','--time',String(start),
                '--width','64','--height','36','--quality','live','--frames','3','--fps','24','--once','--headless',
                '--backend','cpu','--audio-out',target,'-o','mix.png'],{cwd:folder,timeout:60000})
            const bytes=readFileSync(target)
            const index=bytes.indexOf('data')+8
            assert.equal(bytes.length-index,4*frames)
            const mix=mixBlocks(doc,start,async path=>clips[path])
            let base=0
            for(const end of [17,257,900,1800,4123,frames]){
                const channels=await mix(end)
                for(let i=base;i<end;i++)for(let c=0;c<2;c++){
                    compared++
                    const actual=bytes.readInt16LE(index+4*i+2*c)
                    const expected=channels[c][i-base]*32767
                    assert(Math.abs(actual-expected)<1,'sample '+[start,i,c,actual,expected])
                }
                base=end
            }
        }
    }
}finally{rmSync(folder,{recursive:true,force:true})}
assert.equal(compared,324000)
console.log(compared.toLocaleString('en-US'),'stereo channel samples agreed within one PCM unit')
