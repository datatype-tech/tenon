import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {comparison} from '../../editor/ide/web/source-condition.js'

const config=expr=>comparison(expr,[['score','integer'],['tag','string'],['alive','bool'],['x','number']])
const large=config('score >= 9223372036854775806')
assert.deepEqual(large,['score','integer','>=','9223372036854775806'])
assert.deepEqual(config('tag == "室内"'),['tag','string','==','室内'])
assert.deepEqual(config('alive!=false'),['alive','bool','!=',false])
assert.deepEqual(config('x < 2e-2'),['x','number','<',.02])
for(const expression of ['score() > 0','score > 0 || test','score == 0.5','x > "2"','x == 1e555',
    'score < -9223372036854775809','score == 9223372036854775808','alive>0','tag != undefined','missing>1'])
    assert.throws(()=>config(expression))
const parent={postMessage:message=>messages.push(structuredClone(message))}
const origin='http://localhost:9876',messages=[],events={}
const player={window:{},parent,performance,TextDecoder,document:{querySelector:()=>({dataset:{ide:origin}})},
    addEventListener:(key,handler)=>events[key]=handler}
const source=readFileSync(new URL('../../editor/ide/suspend.js', import.meta.url),'utf8')
const suspend=vm.runInNewContext(source+'\n;suspend',player)
let state=0
const memory=new WebAssembly.Memory({initial:1})
new Uint8Array(memory.buffer).set(new TextEncoder().encode('score\0tag\0室内\0'))
const engine={memory,asyncify_get_state:()=>state,asyncify_start_unwind(){state=1},asyncify_stop_rewind(){state=0}}
const debug=suspend({dataset:{}},()=>engine,()=>100,()=>{state=2},assert.fail,[[1,false,1,large]])
const {debugPush:push,debugPop:pop,inspectLine:read,inspectValue:value,suspendLine:stop}=debug.imports
const event=(action,data={})=>events.message({origin,source:parent,data:{tenon:'editor',action,...data}})
const sample=()=>messages.at(-1).value
function resume(mode,id){
    assert(debug.waiting())
    const frame=sample()
    event(mode,{token:frame.serial-1,id})
    assert(debug.waiting())
    event(mode,{token:frame.serial,id})
    assert.equal(state,2)
    assert.equal(stop(frame.id),1)
    assert.equal(state,0)
    assert(!debug.waiting())
}
push()
assert.equal(read(1),0)
assert.equal(read(1),1)
value(0,1,0,9223372036854775805n,0)
assert.equal(stop(1),0)
assert.equal(read(1),1)
value(0,1,0,9223372036854775806n,0)
assert.equal(stop(1),1)
assert.equal(sample().values.score,'9223372036854775806')
assert.equal(sample().visit,3)
resume('next')
push()
assert.equal(stop(2),1)
assert.deepEqual(sample().stackIds,[2,1])
resume('over')
push()
assert.equal(stop(2),0)
pop()
assert.equal(stop(3),1)
assert.deepEqual(sample().stackIds,[3,1])
resume('out')
assert.equal(stop(4),0)
pop()
assert.equal(stop(5),1)
assert.deepEqual(sample().stackIds,[5])
resume('until',8)
assert.equal(stop(6),0)
pop()
push()
assert.equal(stop(7),0)
assert.equal(stop(8),1)
event('statements',{settings:[[3,false,0,config('tag == "室内"')]]})
resume('over')
push()
assert.equal(read(3),1)
value(6,3,0,0,10)
assert.equal(stop(3),1)
assert.deepEqual(sample().stackIds,[3,8])
resume('continue')
pop()
pop()
assert.throws(pop,/underflow/)

/** Resuming is atomic. Stale, read-only or ill-typed edits leave the invocation suspended. */
const canvas={dataset:{}},slots=[['score','integer'],['tag','string'],['ratio','number'],['alive','bool']]
const staged=suspend(canvas,()=>engine,()=>100,()=>{state=2},assert.fail,[[2,false,0,null,slots]])
const changes=staged.imports
new Uint8Array(memory.buffer).set(new TextEncoder().encode('ratio\0alive\0frozen\0'),32)
function capture(){
    assert.equal(changes.inspectLine(2),1)
    changes.inspectValue(0,1,0,1n,0)
    changes.inspectValue(6,3,0,0,10)
    changes.inspectValue(32,0,.75,0,0)
    changes.inspectValue(38,2,1,0,0)
    changes.inspectValue(44,2,0,0,0)
    assert.equal(changes.suspendLine(2),1)
    return sample().serial
}
changes.debugPush()
const token=capture()
const score=['score','integer','-9223372036854775808']
event('continue',{token:token-1,edits:[score]})
assert(staged.waiting())
event('statements',{settings:[[2,false,0,null,[['frozen','bool']]]]})
for(const bad of [['frozen','bool',true],['ratio','number',Infinity],['tag','string','x'.repeat(257)],
    ['tag','string','\uD800'],['tag','string','a\0b'],['alive','bool',0],['score','integer','-1'],
    ['ratio','integer','2'],['alive','bool',true,0],[],false]){
    event('continue',{token,edits:[score,bad]})
    assert(staged.waiting())
    assert.equal(messages.at(-1).type,'rejected')
}
for(const n of ['9223372036854775808','-9223372036854775809','00','1e3',1]){
    event('next',{token,edits:[['score','integer',n]]})
    assert(staged.waiting())
}
events.keydown({code:'F10',ctrlKey:true,preventDefault(){},stopImmediatePropagation(){}})
assert.deepEqual(messages.at(-1).value,{mode:'over',serial:token})
event('next',{token,edits:[['ratio','number',-1.5],score,['alive','bool',false],['tag','string','田🌿']]})
assert.equal(changes.suspendLine(2),2)
assert.equal(changes.debugPending(1),1)
assert.equal(changes.debugData(0,0),-(1n<<63n))
assert.equal(changes.debugData(1,-1),2n)
assert.equal(changes.debugData(1,1),BigInt('🌿'.codePointAt(0)))
assert.equal(changes.debugNumber(2),-1.5)
assert.equal(changes.debugData(3,0),0n)
event('continue',{token:capture()})
assert.equal(changes.suspendLine(2),1)
assert.equal(changes.debugPending(1),0)
changes.debugPop()
