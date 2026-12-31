import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {parseLogic,encodeLogic} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {update} from '../../editor/ide/web/logic-edit.js'
import {newParameter} from '../../editor/ide/web/logic-parameters.js'
import {preflight} from '../../editor/ide/web/preflight.js'

const docs=JSON.parse(readFileSync(new URL('../logic-parameters.json',import.meta.url),'utf8'))
for(const doc of docs.accept)assert.deepEqual(parseLogic(encodeLogic(doc)),doc)
for(const doc of docs.reject)assert.throws(()=>encodeLogic(doc))
const graph=structuredClone(docs.accept[0]),nodes=graph.nodes
const node=id=>nodes.find(n=>n.id===id)
const m=simulator(graph)
for(let i=0;i<602;i++){
    const frame=m.step()
    assert.deepEqual(Object.fromEntries(frame.registers),{gain:-7,boost:-6,scaled:-1.75,zero:-9})
    assert.deepEqual(Object.fromEntries(frame.locals.get('Blend')),{speed:-1,boost:4,enabled:0,trim:.25})
    assert.deepEqual(Object.fromEntries(frame.calls.get('Direct').inputs),{speed:1,boost:-7,enabled:1,trim:1})
    assert.deepEqual(Object.fromEntries(frame.calls.get('Scale').inputs),{x:-.5,factor:4})
    assert.equal(frame.calls.get('Scale').count,2)
}

const fn=node('Blend'),rename=(from,to)=>update(nodes,fn.id,{params:fn.params.map(p=>p.key===from?{...p,key:to}:p)})
assert.throws(()=>rename('enabled','speed'))
assert.throws(()=>update(nodes,fn.id,{key:'enabled'}))
assert.throws(()=>update(nodes,fn.id,{params:fn.params.slice(1)}))
rename('boost','strength')
assert.equal(node('Scale').args[0].source,'strength')
assert.equal(node('Direct').args.at(-1).key,'strength')
assert.equal(node('Direct').field,'boost')
assert.equal(node('Scale').field,'strength')
assert.equal(node('Shift').key,'strength')
assert.equal(node('Send').source,'strength')
assert.equal(simulator(parseLogic(encodeLogic(graph))).step().registers.get('boost'),-6)
update(nodes,'Mul',{params:[{key:'multiplier'}]})
assert.deepEqual(node('Scale').args,[{key:'multiplier',source:'strength'}])
const added=newParameter(nodes,fn)
update(nodes,fn.id,{params:added})
update(nodes,fn.id,{params:added.slice(0,-1)})
assert(encodeLogic(graph))

const logic='assets/tenon.logic.json',behavior='assets/tenon.behavior.json'
const faults=key=>{
    const tree={version:1,root:'A',blackboard:{x:0},inputs:{x:'logic.'+key},nodes:[{id:'A',op:'wait',ticks:1}]}
    return preflight(new Set([logic,behavior]),path=>path===logic?encodeLogic(graph):JSON.stringify(tree))
}
assert.deepEqual(faults('missing'),[])
assert.equal(faults('strength').length,1)
update(nodes,'Direct',{key:'Mul'})
assert(!node('Direct').args)
assert(encodeLogic(graph))

/** Work includes each override. Changing one argument must not bypass the 1024-step bound. */
const inputs=Array.from({length:7},(_,i)=>({key:'p'+i}))
const chain={version:1,nodes:[{id:'T',op:'event',key:'tick',next:'C0'},{id:'F',op:'function',key:'x',params:inputs}]}
for(let i=0;i<60;i++){
    const call={id:'C'+i,op:'call',key:'F',field:'out',args:inputs.map(p=>({...p,value:1}))}
    if(i<59)call.next='C'+(i+1)
    chain.nodes.push(call)
}
assert(encodeLogic(chain))
chain.nodes.at(-1).next='C60'
chain.nodes.push({id:'C60',op:'call',key:'F',field:'out'})
assert.throws(()=>encodeLogic(chain))
