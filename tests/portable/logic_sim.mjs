import './logic_history.mjs'
import './logic_variant.mjs'
import './logic_textures.mjs'
import './logic_nodes.mjs'
import './logic_parameters.mjs'
import './logic_values.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

import {parseLogic,encodeLogic,starter,candidates} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {insert,update,createFunction,arrange} from '../../editor/ide/web/logic-edit.js'

import {surfaceFields,surfaceValue} from '../../editor/ide/web/logic-surface.js'
import {LogicHistory} from '../../editor/ide/web/logic-history.js'

const fixtures=JSON.parse(readFileSync(new URL('../logic-cases.json',import.meta.url),'utf8'))
for(const doc of fixtures.accept)assert.deepEqual(parseLogic(encodeLogic(doc)),doc)
for(const doc of fixtures.reject)assert.throws(()=>encodeLogic(doc))
assert.throws(()=>parseLogic('{"version":1,"nodes":[],"\\u006eodes":[]}'))
assert.throws(()=>parseLogic('{"version":1,"nodes":[]}'+' '.repeat(131072)))
const limit={version:1,nodes:Array.from({length:256},(_,i)=>({id:'T'+i,op:'event',key:'tick'}))}
assert.equal(parseLogic(encodeLogic(limit)).nodes.length,256)
limit.nodes.push({id:'Extra',op:'event',key:'tick'})
assert.throws(()=>encodeLogic(limit))

const scopes=candidates(fixtures.accept[0].nodes,'Double').map(n=>n.id)
assert.deepEqual(scopes,['Switch','Noop'])
const nested=simulator(fixtures.accept[0])
for(let i=0;i<603;i++){
    const state=nested.step()
    assert.deepEqual(Object.fromEntries(state.registers),{x:7,up:1,down:-.25,flag:1,unset:0})
    assert.deepEqual(Object.fromEntries(state.locals.get('Double')),{x:-.25,acc:-.5})
    assert.deepEqual(state.calls.get('Scale'),{input:-.25,output:-.5,count:2})
    assert.deepEqual(state.calls.get('Press'),{input:1,output:1,count:1})
    assert(state.executed.has('On')&&state.executed.has('Emit'))
}
const visual=starter(),rows=visual.nodes
const fn=createFunction(rows)
update(rows,fn.id,{key:'power'})
const middle=insert(rows,'add',{id:fn.id,edge:'next'},null,fn.id)
assert.equal(rows.find(n=>n.op==='return').x,480)
assert.equal(middle.x,240)
assert.throws(()=>update(rows,fn.id,{key:'score'}))
const site=insert(rows,'call',{id:'Count',edge:'next'},null)
update(rows,fn.id,{id:'Score'})
assert.equal(site.key,'Score')
assert.equal(middle.scope,'Score')
assert.throws(()=>update(rows,fn.id,null))
const snapshot=encodeLogic(visual)
middle.x=0
arrange(rows,'Score')
assert.equal(encodeLogic(visual),snapshot)
update(rows,site.id,null)
update(rows,fn.id,null)
assert.deepEqual(visual,starter())
const cyclic=structuredClone(fixtures.accept.find(d=>d.nodes.some(n=>n.op==='wait'&&n.next===n.id)))
arrange(cyclic.nodes)
assert.equal(new Set(cyclic.nodes.map(n=>n.x+','+n.y)).size,cyclic.nodes.length)
assert(encodeLogic(cyclic))

const doc=starter()
const node=insert(doc.nodes,'branch',{id:'Count',edge:'next'})
update(doc.nodes,node.id,{id:'Branch',key:'jumps',test:'le',value:1})
assert.equal(doc.nodes[3].next,'Branch')
const a=insert(doc.nodes,'wait',{id:'Branch',edge:'next'})
const b=insert(doc.nodes,'command',{id:'Branch',edge:'otherwise'})
assert.notEqual(a.y,b.y)
update(doc.nodes,b.id,{key:'move',value:3})
update(doc.nodes,a.id,{value:2,next:'Count'})
const machine=simulator(parseLogic(encodeLogic(doc)))
assert.equal(machine.step({jump:1}).registers.get('jumps'),1)
assert.equal(machine.step().pending,1)
const later=machine.step()
assert.equal(later.command.move,1)
assert.equal(later.registers.get('jumps'),2)
assert.equal(later.pending,0)
update(doc.nodes,b.id,null)
assert(!node.otherwise)
assert.throws(()=>update(doc.nodes,a.id,{id:'Count'}))
const raw=simulator(parseLogic(encodeLogic({version:1,nodes:[
    {id:'A',op:'event',key:'tick',next:'Jump'},
    {id:'Jump',op:'command',key:'jump',value:1,next:'Read'},
    {id:'Read',op:'read',key:'pressed',field:'jump'},
    {id:'B',op:'event',key:'jump',next:'Write'},
    {id:'Write',op:'add',key:'jumps',value:1e6,next:'Twice'},
    {id:'Twice',op:'multiply',key:'jumps',source:'jumps',next:'Light'},
    {id:'Light',op:'place',key:'Lantern',field:'y',source:'pressed'}
]})))
const first=raw.step()
assert.equal(first.registers.get('pressed'),1)
assert(!first.registers.has('jumps'))
const tick=raw.step({jump:1})
assert.equal(tick.registers.get('jumps'),1e6)
assert.equal(tick.outputs.get('Lantern.y'),1)
const surface=simulator(fixtures.accept.at(-1)),trace=new LogicHistory()
const actions=surface.step({aim:.75},trace)
assert.deepEqual(Object.fromEntries(actions.outputs),{'Ochre.metallic':.75,'Ochre.emission.r':10000,'Vase.roughness':0})
assert.equal(trace.inspect(3).outputs.get('Ochre.emission.r'),10000)
assert.equal(surface.step({aim:-1}).outputs.get('Ochre.metallic'),0)
assert.equal(surfaceFields.size,15)
for(const key of surfaceFields.keys()){
    const low=key==='ior'?1:key==='scale'?1e-6:0
    const high=key==='ior'?4:key==='scale'||key.startsWith('emission.')?10000:1
    assert.equal(surfaceValue(key,-5),low)
    assert.equal(surfaceValue(key,12345),high)
}
assert(!first.registers.has('jumps'))
