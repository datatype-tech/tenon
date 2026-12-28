import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Same pure profile reader that the IDE uses, even on Node versions that
// would treat the web directory as CommonJS.
const file=name=>readFileSync(new URL('../../editor/ide/web/'+name+'.js',import.meta.url),'utf8')
const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64')
const {parseControls,encode,assign,mapped,sourceButtons,sourceKey}=await import(moduleURL(
    file('controls-data').replace('./json-data.js',moduleURL(file('json-data')))))
for(const fields of [{bindings:[['F6','none']]},{touch:[['unknown','jump','↑','跳跃']]},
    {bindings:[['PadR1','step']]},{bindings:[['F','jump'],['F','fire']]},{hints:[['F','']]},
    {bindings:'broken'},{touch:[['primary','guard','×','防御'],['primary','jump','↑','跳跃']]},
    {touch:[['right','jump','字数多于四个','跳跃']]},{touch:[['left','jump','1','\ud800']]},
    {hints:[['J','word\nwrap']]},{unknown:0}])
    assert.throws(()=>parseControls(JSON.stringify({version:1,...fields})))
assert.throws(()=>parseControls('{"version":1,"version":1}'))
const test={version:1}
assign(test,'Z','left')
assign(test,'A','none')
assert.deepEqual(parseControls(encode(test)),test)
assert.equal(mapped(test,'A'),'none')
assign(test,'Z','')
assign(test,'A','left')
assert.deepEqual(parseControls(encode(test)),{version:1})
assert.equal(sourceKey('KeyQ'),'Q')
assert.equal(sourceKey('Digit9'),'9')
assert.equal(sourceKey('F3'),undefined)
assert.deepEqual(sourceButtons({id:'DualSense',mapping:'',axes:[0,0,0,0,0,0],buttons:[{pressed:true}]}),['PadSquare'])

export async function controls({click,evaluate,until,script,call}){
    const mode=name=>click('[data-input-mode="'+name+'"]')
    const set=(selector,value)=>evaluate("const i=document.querySelector("+JSON.stringify(selector)+");i.value="+
        JSON.stringify(value)+";for(const type of ['input','change'])i.dispatchEvent(new Event(type,{bubbles:true}))")
    const press=async(key,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code:'Key'+key.toUpperCase(),modifiers})
    }
    await click('#project')
    await click('#popup button[title=操作设置]')
    await until('document.querySelector("#modal[open] [data-answer=yes]")!==null')
    await click('#modal [data-answer=yes]')
    await until('!!app.tab.inputMap?.data')
    await press('u')
    await until('app.tab.inputMap.selected==="U"')
    await set('#input-action','jump')
    await until("app.tab.inputMap.data.bindings?.[0][0]==='U'")
    await press('z',2)
    await until("!app.tab.inputMap.data.bindings?.length")
    await set('#input-action','jump')
    await mode('pad')
    await click('[data-control=PadSquare]')
    await set('#input-action','jump')
    await mode('touch')
    await click('[data-touch="4"]')
    await set('[name=input-item-2]','⇧')
    await set('[name=input-item-3]','跳高')
    await click('#input-apply')
    await mode('hints')
    await click('.imap-hints [data-item="2"]')
    await set('[name=input-item-0]','U')
    await click('#input-apply')
    await click('#split')
    await until('app.tab.mode==="split"&&!!app.tab.inputMap')
    await evaluate('await api.save();await api.open("assets/tenon.controls.json","visual")')
    const doc=parseControls(await script('app.tab.cm.doc.toString()'))
    assert.deepEqual(doc.bindings,[['U','jump'],['PadSquare','jump']])
    assert.deepEqual(doc.touch.at(-1),['primary','jump','⇧','跳高'])
    assert.deepEqual(doc.hints[2],['U','跳跃'])
    assert(!await script('app.issues.some(i=>i.source==="操作设置")'))
}
