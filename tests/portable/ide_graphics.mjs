import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const code=name=>readFileSync(new URL('../../editor/ide/web/'+name+'.js',import.meta.url),'utf8')
const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64')
const {parseGraphics,applyGraphics,encodeGraphics,presets,filters}=await import(moduleURL(
    code('graphics-data').replace('./json-data.js',moduleURL(code('json-data')))))
for(const input of ['null','{}','[]','{"version":true}','{"version":1,"versi\\u006fn":2}','{"version":1}'+' '.repeat(8192)])
    assert.throws(()=>parseGraphics(input))
for(const bad of [{width:1234},{width:318},{width:3856},{aa:null},{aa:'__proto__'},{dlss:'always'},
    {strength:101},{strength:15.4},{anisotropy:3},{unknown:false},{filter:0},{filter:'toString'},
    {detail:65},{detail:-.0001},{filmic:1},{rays:'240'},{rays:95},{rays:-2},{rays:222.5},{rays:3841}])
    assert.throws(()=>encodeGraphics({version:1,...bad}))
const allowed={version:1,filter:'vignette',strength:0,width:3840,rays:96,detail:64,filmic:false,dlss:'available'}
for(const [,,profile] of presets){
    assert.deepEqual(parseGraphics(applyGraphics(allowed,profile)),{...allowed,...profile})
    for(const filter of Object.keys(filters))assert.equal(parseGraphics(applyGraphics(allowed,{filter})).filter,filter)
}
assert.equal(parseGraphics(applyGraphics(allowed,{rays:undefined})).rays,undefined)

async function inspect({click,script,until,call}){
    await click('.gfx-stage .pixel-open')
    await until('document.querySelectorAll(".pixel-rgba i").length===2')
    await click('.pixel-native')
    const percent='parseFloat(document.querySelector(".pixel-tools .mono").textContent)'
    await until(percent+'===100')
    const middle='document.querySelector(".pixel-divider")'
    const {x,y}=await script('((b)=>({x:b.x+b.width/2,y:b.y+b.height/2}))('+middle+'.getBoundingClientRect())')
    for(const [type,dx] of [['mouseMoved',0],['mousePressed',0],['mouseMoved',55],['mouseReleased',55]]){
        await call('Input.dispatchMouseEvent',{type,x:x+dx,y,button:'left',clickCount:1})
    }
    await until('Number('+middle+'.getAttribute("aria-valuenow"))>51')
    // A second finger landing on the divider must still take part in the pinch.
    const gesture=(type,points)=>call('Input.dispatchTouchEvent',{type,touchPoints:points.map((x,i)=>({x,y,id:i+1}))})
    await gesture('touchStart',[x-55,x+55])
    await gesture('touchMove',[x-110,x+110])
    await gesture('touchEnd',[])
    await until(percent+'>175')
    await click('#modal .modal-header button')
    await until('!document.querySelector("#modal[open]")')
}
export async function graphics({click,script,evaluate,until,call},fullDetail=false){
    const set=(id,value)=>evaluate('const n=document.querySelector('+JSON.stringify(id)+');n.value='+
        JSON.stringify(value)+';n.dispatchEvent(new Event("input"));n.dispatchEvent(new Event("change"))')
    await click('#project')
    await click('#popup [title="画质设置"]')
    await until('!!app.tab?.graphics?.data&&!!document.querySelector(".gfx-output")?.dataset.pass')
    assert.equal(await script('document.querySelectorAll(".gfx-grid canvas").length'),8)
    await click('[data-filter=mono]')
    await until('app.tab.graphics.data.filter==="mono"')
    await set('#gfx-gain',100)
    await until('document.querySelector(".gfx-output").dataset.strength==="100"')
    assert(await script('((canvas)=>{const ctx=canvas.getContext("2d"),d=ctx.getImageData(0,0,canvas.width,canvas.height).data;'+
        'let changes=0;for(let i=0;i<d.length;i+=4){if(d[i]!==d[i+1]||d[i+1]!==d[i+2])return false;'+
        'if(d[i]!==d[0])changes++}return changes>1000})(document.querySelector(".gfx-output"))'))
    await inspect({click,script,until,call})
    await set('.gfx-divide',37)
    assert.equal(await script('app.tab.divide'),37)
    await click('.gfx-compare')
    await until('!document.querySelector(".gfx-screen.compare")')
    await click('.gfx-compare')
    await click('#undo')
    await until('app.tab.graphics.data.strength===undefined')
    await click('#redo')
    await until('app.tab.graphics.data.strength===100')
    await click('.gfx-preset:nth-of-type(2)')
    await until('app.tab.graphics.data.aa==="taa"')
    await set('#gfx-width','custom')
    await set('#gfx-width-value',480)
    await set('#gfx-rays','custom')
    await set('#gfx-rays-value',216)
    await set('#gfx-dlss','prefer')
    await set('#gfx-aa','fxaa')
    await until('document.querySelector(".gfx-output").dataset.fxaa==="true"')
    await click('#split')
    await until('app.tab.mode==="split"&&!!document.querySelector(".gfx-output")?.dataset.pass')
    await evaluate('const x=await import("./editor.js");x.replace(app.tab,JSON.stringify({version:1,width:357}))')
    await until('!app.tab.graphics.data&&app.issues.some(i=>i.source==="画质设置")')
    await click('#undo')
    await until('app.tab.graphics?.data?.rays===216&&!app.issues.some(i=>i.source==="画质设置")')
    await click('[data-filter=warm]')
    await until('document.querySelector(".gfx-output").dataset.style==="warm"')
    await evaluate('await api.save()')
    assert.deepEqual(parseGraphics(await script('app.tab.cm.doc.toString()')),
        {version:1,aa:'fxaa',rays:216,width:480,filter:'warm',strength:100,anisotropy:4,detail:1.5,dlss:'prefer'})
    await click('#visual')
    await until('app.tab.mode==="visual"&&!!document.querySelector(".gfx-output")?.dataset.pass')
    if(fullDetail){
        // Keep the independent Ctrl F5 triangle count test at original mesh detail.
        await set('#gfx-detail',0)
        await until('app.tab.graphics.data.detail===0')
        await evaluate('await api.save()')
    }
}
