import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseLogic,encodeLogic} from '../../editor/ide/web/logic-data.js'
import {simulator} from '../../editor/ide/web/logic-sim.js'
import {LogicHistory} from '../../editor/ide/web/logic-history.js'
import {constantFields,nodeRef,surfaceTitle} from '../../editor/ide/web/logic-surface.js'

/** Share the accepted graph, invalid inputs and clamping limits with the native runtime. */
const fixture=JSON.parse(readFileSync(new URL('../logic-nodes.json',import.meta.url),'utf8'))
const graph=parseLogic(encodeLogic(fixture.accept[0]))
assert.deepEqual(graph,fixture.accept[0])
for(const doc of fixture.reject)assert.throws(()=>encodeLogic(doc))
const first=simulator(graph).step({},new LogicHistory()).outputs
assert.deepEqual(Object.fromEntries(first),{
    'Paint.node.Hue.r':0,'Panel.node.Hue.b':1,'Paint.node.Gain':.75,
    'Paint.node.Missing':.9,'Panel.node.Gain.r':.25,'Gone.node.Low':-1024,'Gone.node.High.r':1024
})
assert.deepEqual(nodeRef('node.Hue.b'),{name:'Hue',component:2})
assert.deepEqual(nodeRef('node._gain'),{name:'_gain',component:-1})
assert(nodeRef('node.'+'X'.repeat(64)))
assert.equal(nodeRef('node.Gain\n'),null)
assert.match(surfaceTitle('node.Hue.g'),/Hue · G$/)
const source=new URL('../../samples/levels/Celadon.material.json',import.meta.url)
const material=JSON.parse(readFileSync(source,'utf8'))
material.surface_graph.nodes.push({id:'Detached',op:'value',value:.15})
assert.deepEqual(constantFields(material),['node.Glaze.r','node.Glaze.g','node.Glaze.b',
    'node.Gold.r','node.Gold.g','node.Gold.b','node.Rough'])
assert.deepEqual(constantFields({}),[])
