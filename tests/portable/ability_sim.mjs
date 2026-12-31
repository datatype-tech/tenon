import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {parseAbilities,encodeAbilities,starter,signal,path} from '../../editor/ide/web/ability-data.js'
import {preflight,ruleReferences} from '../../editor/ide/web/preflight.js'
import {rename,insert,remove,shift,toggle} from '../../editor/ide/web/ability-edit.js'
import {actor,encounter} from '../../editor/ide/web/ability-sim.js'

const root=fileURLToPath(new URL('../..',import.meta.url))
const input=join(root,'tests/ability-cases.json')
const doc=parseAbilities(readFileSync(input,'utf8'))
const rejected=JSON.parse(readFileSync(join(root,'tests/ability-rejections.json'),'utf8'))
assert.deepEqual(parseAbilities(encodeAbilities(starter())),starter())
assert.deepEqual(parseAbilities(encodeAbilities(doc)),doc)
for(const [field,value] of rejected){
    const bad=structuredClone(doc)
    const route=field.split('.'),key=route.pop()
    const object=route.reduce((value,k)=>value[k],bad)
    object[key]=value
    assert.throws(()=>encodeAbilities(bad),field)
}
assert.throws(()=>parseAbilities(encodeAbilities(doc)+' '.repeat(131072)))
assert.throws(()=>parseAbilities(encodeAbilities(doc).replace('"tags"','"tags":[],"\\u0074ags"')))
assert.equal(signal('ability.foo.Dash'),null)
assert.equal(signal('ability.tag.Bad.Name'),null)
const tree='assets/tenon.behavior.json'
const data={version:1,root:'Stop',blackboard:{v:1},inputs:{v:'ability.fired.Dash'},nodes:[{id:'Stop',op:'wait',ticks:2}]}
const files=new Map([[tree,JSON.stringify(data)]])
const inspect=()=>preflight(files,key=>files.get(key))
assert.equal(inspect().length,1)
files.set(path,encodeAbilities(doc))
assert.deepEqual(inspect(),[])
assert.equal(ruleReferences(data,files.get(tree))[0].to,path)
data.inputs.v='ability.tag.Dash'
files.set(tree,JSON.stringify(data))
assert.match(inspect()[0].message,/ability\.tag\.Dash/)

const revised=structuredClone(doc)
rename(revised,'tags',0,'Fast')
rename(revised,'attributes',0,'Fuel')
rename(revised,'effects',0,'Haste')
rename(revised,'attributes',2,'Velocity')
assert.equal(revised.effects[0].tag,'Fast')
assert.equal(revised.effects[0].attribute,'Velocity')
assert.equal(revised.abilities[0].resource,'Fuel')
assert.deepEqual(revised.abilities[0].effects,['Haste'])
assert.deepEqual(revised.abilities[2].require,['Fast'])
assert.deepEqual(revised.bindings.map(b=>b.key),['Fast','Velocity'])
assert.throws(()=>rename(revised,'tags',0,'Stunned'))
for(const group of ['attributes','effects','tags'])assert.throws(()=>remove(revised,group,0))
for(const group of ['attributes','effects','tags','abilities','bindings']){
    const before=encodeAbilities(revised)
    const index=insert(revised,group)
    assert.equal(index,revised[group].length-1)
    assert.equal(shift(revised[group],index,-1),index-1)
    parseAbilities(encodeAbilities(revised))
    remove(revised,group,index-1)
    assert.equal(encodeAbilities(revised),before)
}
toggle(revised.abilities[0],'require','Stunned')
assert.deepEqual(revised.abilities[0].block,[])
assert.deepEqual(revised.abilities[0].require,['Stunned'])
toggle(revised.abilities[0],'require','Stunned')
assert.deepEqual(revised.abilities[0].require,[])
assert.deepEqual(parseAbilities(encodeAbilities(revised)),revised)

function targets(){
    const doc=parseAbilities(readFileSync(join(root,'tests/impact-cases.json'),'utf8'))
    const duel=encounter(doc)
    const {source,target}=duel
    const cast=()=>duel.step({request:'Bolt'}).events
    assert.deepEqual(cast().map(e=>e.phase),['commit','resist'])
    target.flag('Marked',true)
    target.flag('Immune',true)
    assert.equal(cast().at(-1).reason,'block')
    target.flag('Immune',false)
    const hit=cast()
    assert.deepEqual(hit.map(e=>e.phase),['commit','impact','instant','start','start'])
    assert(hit.slice(1).every(e=>e.target))
    assert.equal(cast().at(-1).reason,'stacks')
    assert.equal(source.read('attribute','Energy'),0)
    assert.equal(source.read('attribute','Health'),100)
    assert.equal(target.read('attribute','Health'),90)
    assert.equal(target.read('attribute','Speed'),5)
    for(let i=0;i<6;i++)duel.step()
    assert.equal(target.read('attribute','Health'),84)
    assert.equal(target.read('attribute','Speed'),8)
    assert.throws(()=>remove(doc,'effects',0))
    assert.throws(()=>remove(doc,'tags',0))
    rename(doc,'effects',0,'Strike')
    rename(doc,'tags',0,'Focus')
    assert.deepEqual(doc.abilities[0].targetRequire,['Focus'])
    assert.deepEqual(doc.abilities[0].impacts,['Strike','Frost','Burn'])
    toggle(doc.abilities[0],'targetBlock','Focus')
    assert.deepEqual(doc.abilities[0].targetRequire,[])
    assert.deepEqual(parseAbilities(encodeAbilities(doc)),doc)
}
targets()

function step(a,i){
    const buttons=[],requests=[]
    if(i%7<=2)buttons.push('dash')
    if(i%9<7)buttons.push('fire')
    if(i%17===3)buttons.push('guard')
    if(i%12===2)buttons.push('jump')
    a.flag('Stunned',i%41===22)
    if(i%23===1)requests.push('Run')
    if(i%53===3)requests.push('Zap')
    if(i%73===7)requests.push('Shield')
    const {output,events}=a.step({buttons,requests,cancel:i%61===4?'Heal':''})
    const bits=['jump','fire','dash','guard'].reduce((n,key,i)=>n+(output.has(key)?1<<i:0),0)
    const row=[(bits*255+127)*255+127]
    for(const {id} of doc.attributes)row.push([a.read('attribute',id),a.stats.get(id).base].join('/'))
    for(const key of doc.tags)row.push(a.read('tag',key))
    for(const {id} of doc.effects)row.push([a.read('stacks',id),a.read('remaining',id)].join('/'))
    for(const {id} of doc.abilities){
        row.push([a.read('cooldown',id),a.read('casting',id),a.read('fired',id),a.timers.get(id).reason].join('/'))
    }
    for(const e of events)row.push([e.phase,e.id,e.cue,e.amount].join('/'))
    return row.join(' ')
}

const [bid,library]=process.argv.slice(2)
const actual=execFileSync(bid,['run','-O2','--root',root,'--link',library,join(root,'tests/bid/ability_trace.bid'),'--',input],
    {cwd:root,encoding:'utf8',timeout:110000}).trim().split('\n')
assert.equal(actual.length,1200)
const a=actor(doc)
for(const [i,line] of actual.entries())assert.equal(step(a,i),line,'Ability preview diverged on frame '+(i+1))
console.log(rejected.length,'invalid files, cross-references, projections and',actual.length,'Bid/JS frames OK')
