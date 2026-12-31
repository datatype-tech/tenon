import assert from 'node:assert/strict'
import {collections,updateCollection} from '../../editor/ide/web/timeline-collections.js'
import {operation} from '../../editor/ide/web/timeline-keys.js'
import {validate,encode,decode,lanes} from '../../editor/ide/web/timeline-format.js'
import {availableProperties,variantTargets} from '../../editor/ide/web/timeline-properties.js'

/** A named set controls several slots, including channels whose owners are mesh aliases. */
const nodes=[
    {name:'Clay',values:{type:'material'}},
    {name:'Pot',values:{type:'sphere',material:'Clay'}},
    {name:'Base',values:{type:'box'}}
]
const material=['Palette',['Pot','Base']]
const film={version:1,duration:3,collections:[material],properties:[
    ['@Palette','color',[[0,[0,1,0],'smooth'],[3,[1,0,0],'linear']]],
    ['Base','roughness',[[0,.4,'smooth']]]
]}
assert.deepEqual(decode(encode(film)),film)
assert.equal(lanes(film).find(l=>l.kind==='properties').who,'@Palette')
const options=availableProperties(nodes,film.properties,[],collections(film.collections))
const fields=entry=>options(entry).map(([key])=>key)
assert(fields(nodes[0]).includes('roughness'))
assert(!fields(nodes[0]).includes('color.r'))
assert(!fields(nodes[2]).includes('roughness'))
assert.deepEqual(variantTargets(nodes,film),[])
for(const rows of [null,false,{},['Palette'],[material,material],[['Solo',[]]],[['Bad',['Pot','Pot']]],
    [['Valid',['@Palette']]],[['6Name',['Pot']]],[['Key',['Demo.Name']]],[['a'.repeat(65),['Pot']]],
    Array.from({length:129},(_,i)=>['Set'+i,['Pot']]),[['Crowd',Array.from({length:257},(_,i)=>'x'+i)]]])
    assert.throws(()=>validate({...film,collections:rows}))
assert.throws(()=>validate({...film,properties:[...film.properties,['Pot','color.b',[[0,1,'linear']]]]}))
assert.throws(()=>validate({...film,properties:[['@Palette','light',[[0,[0,0,0],'linear']]]]}))
assert.throws(()=>validate({...film,variants:[['Base',[[0,'Clay']]]]}))
assert.throws(()=>validate({...film,collections:[]}))
assert.throws(()=>operation(film,null,g=>updateCollection(g,'Palette',null)))
const clone=structuredClone(film)
const changed=operation(film,null,g=>{updateCollection(g,'Palette','Earth',['Pot'])})
const edited=decode(changed.text)
assert.equal(edited.properties[0][0],'@Earth')
assert.equal(edited.collections[0][0],'Earth')
assert.deepEqual(film,clone)
edited.properties.shift()
updateCollection(edited,'Earth',null)
assert(!('collections' in edited))
validate(edited)
