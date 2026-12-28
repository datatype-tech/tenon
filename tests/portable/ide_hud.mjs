import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const file=name=>readFileSync(new URL('../../editor/ide/web/'+name+'.js',import.meta.url),'utf8')
const data=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64')
const url=data(file('hud-data').replace('./json-data.js',data(file('json-data'))))
const {preset,create,encode,parseHud,position,reanchor,screens,unique}=await import(url)
const {transform,outside,bringInside}=await import(data(file('hud-geometry').replace('./hud-data.js',url)))
for(const name of ['station','title','empty'])assert.deepEqual(parseHud(encode(preset(name))),preset(name))
const doc=preset('station')
const item=doc.widgets[0]
assert.equal(unique(doc,'Plate'),'Plate1')
const sample=(widgets,extra={})=>encode({version:1,widgets,...extra})
for(const attrs of [{type:'dialog'},{id:'楼'}, {id:'2nd'},{w:null},{h:-4},{locked:1},{hidden:0},{opacity:1.001},
    {anchor:'ccx'},{color:'#0ac'},{color:'rgb(1,2,3)'},{x:NaN},{y:4097},{radius:-1},{typo:''},{size:3}]){
    assert.throws(()=>sample([{...item,...attrs}]))
}
for(const src of ['','//bad.png','bad.svg','未找到','../x.jpg','a/b/../b.png','a\\b.jpg','a\nb.png','c:/x.png']){
    assert.throws(()=>sample([{...create('image',src),id:'Logo'}]))
}
assert.throws(()=>sample([item,item]))
assert.throws(()=>sample([item],{latin:'../Latin.ttf'}))
assert.throws(()=>sample([{...create('button'),id:'Go',action:'move'}]))
assert.throws(()=>sample([{...create('text'),id:'Text',en:'\ud800'}]))
assert.throws(()=>parseHud('{"widgets":[],"version":1,"version":1}'))
assert.throws(()=>parseHud(' '.repeat(131072)+'{}'))
assert.throws(()=>sample(Array.from({length:65},(_,i)=>({...item,id:'A'+i}))))
assert(sample([{...create('image','标记/发光.png'),id:'Logo'}],{latin:'Fonts/Bold.ttf'}))
const wide=screens['16:9']
const right=reanchor({...item},wide,'br')
assert.deepEqual(position(right,wide),position(item,wide))
const taller=position(right,[580,570])
assert.deepEqual(taller,{x:item.x+100,y:item.y+300})
const {widget}=transform(right,wide,[],'nw',10,8,false,2)
assert.deepEqual(position(widget,wide),{x:item.x+10,y:item.y+8})
assert.equal(right.x,widget.x)
assert.equal(widget.h,right.h-8)
assert.equal(transform(right,wide,[],'s',120,-400,false,1).widget.h,1)
const center=transform(item,wide,[],'',165,76,true,1)
assert.equal(center.gx,240)
assert.equal(center.widget.x+center.widget.w/2,240)

for(const ratio of Object.values(screens)){
    for(const name of ['station','title'])assert(!preset(name).widgets.some(w=>outside(w,ratio)))
    for(const anchor of ['tl','tc','tr','cl','cc','cr','bl','bc','br']){
        for(const w of [{...item,x:-1000,y:1000,anchor},{...item,x:301,y:300,w:1300,h:1800,anchor}]){
            assert(outside(w,ratio))
            assert(!outside(bringInside(w,ratio),ratio))
            assert.equal(w.anchor,anchor)
        }
    }
}
export async function hud({click,script,call,until,evaluate}){
    const field=(key,val)=>evaluate("const n=document.querySelector('[name=hud-"+key+
        "]'); n.value="+JSON.stringify(val)+";n.dispatchEvent(new Event('change',{bubbles:true}))")
    const key=async(key,code,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code,modifiers})
    }
    const drag=async(sel,dx,dy)=>{
        const r=await script("document.querySelector("+JSON.stringify(sel)+").getBoundingClientRect().toJSON()")
        for(const [type,delta] of [['mousePressed',0],['mouseMoved',1],['mouseReleased',1]])
            await call('Input.dispatchMouseEvent',{type,x:r.x+r.width/2+dx*delta,y:r.y+r.height/2+dy*delta,
                button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1})
    }
    await click('#project')
    await click('#popup [title=游戏界面]')
    await until('!!document.querySelector("#modal[open] [data-preset=station]")')
    await click('#modal [data-preset=station]')
    await until('!!app.tab.hud?.data')
    await click('[data-layer=Sector] button')
    await field('text','遗迹 07')
    await until('app.tab.hud.item()?.text==="遗迹 07"')
    await drag('[data-widget=Sector]',40,61)
    await until('app.tab.hud.item()?.x>28')
    await key('z','KeyZ',2)
    await until('app.tab.hud.item()?.x===28')
    await click('[data-anchor=tr]')
    await until('app.tab.hud.item()?.anchor==="tr"')
    assert.equal(await script('app.tab.hud.item().x'),-382)
    const ratio=val=>evaluate("const n=document.querySelector('.hud-tools select');n.value="+
        JSON.stringify(val)+";n.dispatchEvent(new Event('change'))")
    await ratio('9:16')
    await until('!document.querySelector(".hud-foot .hud-warning").hidden')
    await click('[data-layer=Jump] button')
    await click('.hud-foot .hud-warning')
    await until('app.tab.hud.selected==="Sector"')
    await click('button[title="移回画布"]')
    await until('document.querySelector(".hud-foot .hud-warning").hidden')
    assert.equal(await script('app.tab.hud.item().x'),-340)
    await ratio('16:9')
    await click('[data-layer=Power] button')
    await field('value',.42)
    await until('app.tab.hud.item().value===.42')
    await drag('[data-edge=e]',20,0)
    await until('app.tab.hud.item().w>108')
    await click('.hud-foot button[title^="复制控件"]')
    await until('app.tab.hud.item().id==="Power1"')
    await click('.hud-foot button[title^="删除控件"]')
    await until('!document.querySelector("[data-widget=Power1]")')
    await click('[data-layer=Jump] button')
    await field('action','dash')
    await until('app.tab.hud.item().action==="dash"')
    await click('#split')
    await until('app.tab.mode==="split"&&!!app.tab.hud')
    await evaluate('await api.save();await api.open("assets/tenon.hud.json","visual")')
    const out=parseHud(await script('app.tab.cm.doc.toString()'))
    assert.equal(out.widgets.length,6)
    assert.equal(out.widgets[2].text,'遗迹 07')
    assert.equal(out.widgets[4].value,.42)
    assert.equal(out.widgets[5].action,'dash')
    assert(!await script('app.issues.some(i=>i.source==="游戏界面")'))
}
