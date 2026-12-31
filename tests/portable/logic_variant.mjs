import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseLogic,encodeLogic} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {LogicHistory} from '../../editor/ide/web/logic-history.js'
import {expression} from '../../editor/ide/web/logic-edit.js'

/** Use the same scene actions and source inputs as the compiled game test. */
const fixture=JSON.parse(readFileSync(new URL('../logic-variants.json',import.meta.url),'utf8'))
const graph=parseLogic(encodeLogic(fixture.accept[0]))
assert.deepEqual(graph,fixture.accept[0])
for(const doc of fixture.reject)assert.throws(()=>encodeLogic(doc))
const game=simulator(graph),trace=new LogicHistory()
const input=command=>game.step(command,trace).outputs.get('Pot.material')
assert.match(expression(graph.nodes[1]),/Bronze/)
assert.equal(input({}),'Glaze')
assert.equal(trace.inspect(trace.find('Pick')).outputs.get('Pot.material'),'Bronze')
assert.equal(input({fire:1}),'Bronze')
assert.equal(input({reset:1}),'')
assert.equal(input({guard:1,turn:-.5}),'Glaze')
assert.equal(input({guard:1,turn:0}),'')
assert.equal(input({guard:1,turn:.25}),'Glaze')
assert.equal(input({}),'Glaze')
assert.equal(trace.inspect(trace.find('Pick')).outputs.get('Pot.material'),'Bronze')
