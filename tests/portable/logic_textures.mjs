import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseLogic,encodeLogic} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {LogicHistory} from '../../editor/ide/web/logic-history.js'
import {expression} from '../../editor/ide/web/logic-edit.js'
import {hasImage,textureFields,sourceKey} from '../../editor/ide/web/logic-surface.js'

/** Share both valid documents and type errors with the compiled game. */
const fixture=JSON.parse(readFileSync(new URL('../logic-textures.json',import.meta.url),'utf8'))
const graph=parseLogic(encodeLogic(fixture.accept[0]))
assert.deepEqual(graph,fixture.accept[0])
for(const doc of fixture.reject)assert.throws(()=>encodeLogic(doc))
const game=simulator(graph),trace=new LogicHistory()
const step=command=>game.step(command,trace).outputs
assert.match(expression(graph.nodes[1]),/Clay\.albedo_map.*Glaze/)
const first=step({})
assert.equal(first.get('Clay.albedo_map'),'Gold')
assert.equal(first.get('Clay.normal_map'),'Gold')
assert.equal(first.get('Clay.roughness'),.33)
assert.equal(trace.inspect(trace.find('Pick')).outputs.get('Clay.albedo_map'),'Glaze')
assert.equal(step({fire:1}).get('Clay.albedo_map'),'Glaze')
assert.equal(step({reset:1}).get('Clay.albedo_map'),'')
assert.equal(step({guard:1,turn:-.75}).get('Clay.albedo_map'),'Gold')
assert.equal(step({guard:1,turn:0}).get('Clay.albedo_map'),'')
assert.equal(step({mute:1}).get('Clay.albedo_map'),'Absent')
assert.equal(trace.inspect(trace.find('Switch')).outputs.get('Clay.albedo_map'),'Gold')
assert.equal(textureFields.size,5)
for(const slot of textureFields.keys()){
    assert(hasImage({[slot]:'asset.png'},slot))
    assert(hasImage({[slot]:'pages.TVT'},slot))
    assert(!hasImage({[sourceKey(slot)]:'Other'},slot))
}
assert(hasImage({surface_graph:{outputs:{height:'Wave'}}},'normal_map'))
assert(!hasImage({surface_graph:{outputs:{height:'Wave'}}},'albedo_map'))
