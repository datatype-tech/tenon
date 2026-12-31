import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseLogic,encodeLogic} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {calculate,calculations} from '../../editor/ide/web/logic-operations.js'
import {valuePlans} from '../../editor/ide/web/logic-values.js'
import {wirePatch,options} from '../../editor/ide/web/logic-wire-edit.js'
import {arrange,insert,update} from '../../editor/ide/web/logic-edit.js'
import {preflight} from '../../editor/ide/web/preflight.js'

const cases=JSON.parse(readFileSync(new URL('../logic-values.json',import.meta.url),'utf8'))
for(const doc of cases.accept)assert.deepEqual(parseLogic(encodeLogic(doc)),doc)
for(const doc of cases.reject)assert.throws(()=>encodeLogic(doc),JSON.stringify(doc))
for(const [key,a,b,c,want] of cases.operators)assert.equal(calculate(key,a,b,c),want,key)
assert.deepEqual(new Set(cases.operators.map(row=>row[0])),new Set(Object.keys(calculations)))

const graph=structuredClone(cases.accept[0])
const names=new Map(graph.nodes.map(n=>[n.id,n]))
const plan=valuePlans(names)
assert.equal(plan.get(names.get('Call')).length,5)
const sim=simulator(graph)
const first=sim.step({move:-.75,fire:1})
assert.equal(first.command.jump,1)
assert.equal(first.command.move,.75)
assert.equal(first.registers.get('score'),1)
assert.equal(first.registers.get('feedback'),1.5)
assert.deepEqual(first.values.get('Sum'),{count:4,first:.5,value:1.5,consumer:'Check'})
assert(!first.executed.has('Unused'))
const second=sim.step({move:-.75,fire:1})
assert.equal(second.registers.get('score'),9)
assert.equal(second.locals.get('Boost').get('y'),3)
assert.deepEqual(second.values.get('Product'),{first:9,value:9,count:1,consumer:'Return'})
const off=sim.step({move:-.75})
assert.equal(off.registers.get('score'),-1)
assert.equal(off.command.jump,0)
assert(!off.executed.has('Product'))
let step
for(let i=0;i<600;i++)step=sim.step({move:-.75,fire:1})
assert.equal(step.registers.get('score'),1e6)
assert.equal(step.registers.get('level'),603)

const logic='assets/tenon.logic.json',behavior='assets/tenon.behavior.json'
function check(key){
    const tree={version:1,root:'A',blackboard:{x:0},inputs:{x:'logic.'+key},nodes:[{id:'A',op:'wait',ticks:1}]}
    return preflight(new Set([logic,behavior]),path=>path===logic?encodeLogic(graph):JSON.stringify(tree))
}
assert.equal(check('unassigned').length,0)
assert.equal(check('flag').length,1)
update(graph.nodes,'Boost',{key:'velocity',params:[{key:'y'},{key:'flag',input:'bool'}]})
assert.equal(names.get('Product').operands[0].source,'velocity')
assert.throws(()=>update(graph.nodes,'Boost',{params:[{key:'y'}]}))
encodeLogic(graph)

/** Disconnect the same node everywhere without dropping unrelated arguments. */
const wires=structuredClone(graph),all=wires.nodes,find=id=>all.find(n=>n.id===id)
update(all,'Twice',{id:'Doubled'})
assert.equal(find('Call').wire,'Doubled')
assert.equal(find('Call').args[0].wire,'Doubled')
assert.equal(find('Large').operands[0].wire,'Doubled')
assert(!options(all,find('Sum'),'number').includes(find('Doubled')))
assert(!options(all,find('Sum'),'number').includes(find('Active')))
arrange(all)
assert(find('Stick').x<find('Sum').x)
assert(find('Sum').x<find('Doubled').x)
assert(find('Doubled').x<find('Call').x)
assert.equal(simulator(parseLogic(encodeLogic(wires))).step({move:-.75,fire:1}).registers.get('score'),1)
update(all,'Doubled',null)
assert.equal(find('Call').value,0)
assert.deepEqual(find('Call').args,[{key:'flag',wire:'Active'}])
assert.deepEqual(find('Large').operands[0],{value:0})
update(all,'Call',wirePatch(find('Call'),'arg-flag',''))
assert(!find('Call').args)
const link=insert(all,'set',{id:'Stick',edge:'data'})
assert.equal(link.wire,'Stick')
assert.throws(()=>insert(all,'if',{id:'Stick',edge:'data'}))
update(all,'Stick',{key:'abs'})
assert.deepEqual(find('Stick').operands,[{input:'move'}])
update(all,'Stick',{key:'all'})
assert.deepEqual(find('Stick').operands,[{value:0},{value:0}])
assert.throws(()=>encodeLogic(wires))
update(all,'Stick',{key:'axis'})
assert(encodeLogic(wires))

/** Count shared branches once per consuming action, including disconnected subgraphs. */
function chain(depth,uses){
    const nodes=[{id:'E',op:'event',key:'begin',next:'Take0'}]
    for(let i=0;i<depth;i++){
        const a=i?{wire:'V'+(i-1)}:{value:1}
        nodes.push({id:'V'+i,op:'math',key:'add',operands:[a,a]})
    }
    for(let i=0;i<uses;i++)nodes.push({id:'Take'+i,op:'set',key:'x',wire:'V'+(depth-1),next:i+1<uses?'Take'+(i+1):''})
    return {version:1,nodes}
}
const heavy=parseLogic(encodeLogic(chain(92,11)))
const frame=simulator(heavy).step()
assert.equal(frame.registers.get('x'),1e6)
assert.equal(frame.values.get('V0').count,11)
assert.throws(()=>encodeLogic(chain(93,11)),/1024|1,024/)
