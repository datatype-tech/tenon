import assert from 'node:assert/strict'
import {indexLinks,closure,routes,arrangeLinks,impact} from '../../editor/ide/web/link-index.js'
import {addSources,referencesTo} from '../../editor/ide/web/link-sources.js'
const file=(path,size=10)=>[path,{path,size}]
const files=new Map(['start','a','b','last'].map(p=>file(p)))
const edge=(from,to,field='src',line=1)=>({from,to,field,line})
const sample=edges=>({nodes:[],edges,issues:[]})
const graph=sample([edge('start','a'),edge('start','b'),edge('a','last'),edge('b','last'),edge('b','last','map',8),
    edge('a','a','material'),edge('last','start'),edge('b','lost'),edge('b','sdk/one')])
const all=indexLinks(graph,files)
assert.equal(all.get('last').incoming.get('b').length,2)
assert.equal(all.get('a').local.length,1)
assert.equal(closure(all,'start','outgoing',1).count,2)
assert.equal(closure(all,'start','incoming').count,3)
assert.deepEqual(routes(all,'start','outgoing','last'),['start','a','last'])
assert.deepEqual(routes(all,'start','incoming','lost'),[])
const report=impact(all,'start')
assert.equal(report.outgoing.size,30)
assert.equal(report.outgoing.count,5)
assert.equal(report.outgoing.missing,1)
assert.equal(report.outgoing.unknown,1)
assert.equal(report.edges.length,graph.edges.length)
const layout=arrangeLinks(all,'start',2)
assert.equal(layout.positions.size,6)
assert.equal(layout.positions.get('last').col,-1)
assert.equal(layout.wires.length,7)
assert.equal(arrangeLinks(all,'start',2,'incoming').positions.size,4)
const wide=indexLinks(sample(Array.from({length:200},(_,i)=>edge('root','asset'+i))),new Map())
assert.equal(arrangeLinks(wide,'root').omitted,81)
assert.equal(impact(wide,'root').outgoing.count,200)
const refs=sample([edge('main','lib/a'),edge('lib/a','lib/b'),edge('main','lib/b'),edge('main','lib/a'),
    edge('other','library')])
assert.deepEqual(referencesTo(refs,'lib'),['main'])
assert.deepEqual(referencesTo(refs,'lib/b'),['lib/a','main'])
const data={
    'tenon.assets':'# library\ngame/audio/bell.wav\n',
    'game.bid':'// "unused.tnm"\n"/assets/Game.tnm"; /* \n "missing.tnm" */ "bell.wav"; "same.wav"; "lost.tnm";',
    'assets/tracks/Cut.film.json':'{"speech":[[1,"lines/wave.ogg"],[5,"lost.ogg"]]}'
}
const set=new Map([...Object.keys(data),'assets/Game.tnm','assets/tracks/lines/wave.ogg',
    'assets/1/same.wav','assets/2/same.wav'].map(p=>file(p)))
const update=()=>addSources(sample([]),set,path=>data[path],true)
const first=update()
assert.deepEqual(first.edges.map(e=>[e.to,e.line]),[['sdk/game/audio/bell.wav',2],['assets/Game.tnm',2],
    ['sdk/game/audio/bell.wav',3],['assets/lost.tnm',3],['assets/tracks/lines/wave.ogg',0],['assets/tracks/lost.ogg',0]])
assert.equal(first.issues.length,2)
data['game.bid']='"1/same.wav"'
assert.equal(update().edges[1].to,'assets/1/same.wav')
assert.equal(update().issues.length,1)

const hud='assets/tenon.hud.json'
set.set(hud,file(hud)[1])
data[hud]=JSON.stringify({latin:'fonts/Main.ttf',han:'../illegal.ttf',
    widgets:[{id:'Logo',type:'image',src:'icon.png'},{type:'button',src:'unused.png'}]})
const hudRefs=()=>update().edges.filter(e=>e.from===hud)
assert.deepEqual(hudRefs().map(e=>[e.to,e.field,e.entity]),
    [['assets/fonts/Main.ttf','latin',''],['assets/icon.png','src','Logo']])
assert.equal(update().issues.filter(e=>e.file===hud).length,2)
set.set('assets/icon.png',file('assets/icon.png')[1])
assert.equal(update().issues.filter(e=>e.file===hud).length,1)
assert.deepEqual(referencesTo(update(),'assets/fonts'),[hud])
data[hud]='{"widgets":[]}'
assert.deepEqual(hudRefs(),[])
const material='assets/surfaces/Paper.material.json'
set.set(...file(material))
data[material]='{"version":1,"albedo_map":"../icon.png","normal_map":"folds.png"}'
assert.deepEqual(update().edges.filter(e=>e.from===material).map(e=>[e.to,e.field]),
    [['assets/icon.png','albedo_map'],['assets/surfaces/folds.png','normal_map']])
assert.equal(update().issues.filter(e=>e.file===material).length,1)
data[material]='{"version":1,"albedo_map":"../../escape.png"}'
assert(!update().edges.some(e=>e.from===material))
assert.equal(update().issues.filter(e=>e.file===material).length,1)

export async function links({click,script,evaluate,until},local){
    const model='assets/marble_bust_01/marble_bust_01.gltf'
    const search='.link-library input'
    const set=(selector,value)=>evaluate('const f=document.querySelector('+JSON.stringify(selector)+
        '); f.value='+JSON.stringify(value)+';f.dispatchEvent(new Event("input"));f.dispatchEvent(new Event("change"))')
    await click('#project')
    await click('#popup button[title="资源依赖图"]')
    await until('!!document.querySelector("#modal[open] .link-card")')
    await set(search,'MARBLE_BUST_01.gltf')
    assert.equal(await script('document.querySelectorAll(".link-file").length'),1)
    await click('.link-file')
    assert.equal(await script('document.querySelector(".link-card.central").title'),model)
    assert.equal(await script('document.querySelectorAll(".link-card").length'),6)
    assert.equal(await script('document.querySelectorAll(".link-world>svg>path").length'),5)
    await set('.link-tools [aria-label="依赖深度"]','3')
    const bid='.link-card[data-resource="game/meridian.bid"]'
    await click(bid)
    assert.equal(await script('document.querySelectorAll(".link-world path.route").length'),2)
    await click('.link-data [title="以此文件为中心"]')
    assert.equal(await script('document.querySelector(".link-card.central").title'),'game/meridian.bid')
    await click('.link-tools [title="上一个中心"]')
    assert.equal(await script('document.querySelector(".link-card.central").title'),model)
    await set('.link-tools [aria-label="显示方向"]','outgoing')
    assert.equal(await script('document.querySelectorAll(".link-card").length'),5)
    await set('.link-tools [aria-label="显示方向"]','incoming')
    await click('.link-card[data-resource="assets/Atrium.tnm"]')
    await click('.link-data .link-location[title^="game/meridian.bid"]')
    await until('app.tab.path==="game/meridian.bid"&&!!app.tab.cm')
    assert.equal(await script('app.tab.cm.doc.lineAt(app.tab.cm.selection.main.head).number'),14)
    await evaluate('await api.open("assets/Atrium.tnm","visual")')
    await until('app.scene?.path==="assets/Atrium.tnm"')
    if(local){
        /** Cancel a folder move. References from within the folder itself
         * should not be presented as external dependents. */
        await script('void api.remove(app.files.get("assets/marble_bust_01"))')
        await until('document.querySelector("#modal[open] .dialog-text")?.textContent.includes("Atrium.tnm")')
        assert(!await script('document.querySelector("#modal .dialog-text").textContent.includes(".gltf")'))
        await click('#modal [data-answer=""]')
        await until('!document.getElementById("modal").open')
        assert(await script('app.files.has('+JSON.stringify(model)+')'))
    }
}

const {preflight}=await import('../../editor/ide/web/preflight.js')
const aiPath='assets/tenon.behavior.json',logicPath='assets/tenon.logic.json'
const group=new Map([file(aiPath),file(logicPath)])
data[aiPath]=JSON.stringify({version:1,root:'Wait',blackboard:{score:0},inputs:{score:'logic.total'},
    nodes:[{id:'Wait',op:'wait',ticks:1}]},null,2)
set.set(aiPath,file(aiPath)[1])
assert.deepEqual(referencesTo(update(),logicPath),[aiPath])
const precheck=()=>preflight(group,key=>data[key])
assert.deepEqual(precheck(),[])
group.delete(logicPath)
assert.equal(precheck()[0].line,8)
group.set(logicPath,file(logicPath)[1])
data[logicPath]=JSON.stringify({version:1,nodes:[{id:'Start',op:'event',key:'tick'},
    {id:'NoSlot',op:'command',key:'fire',value:1}]})
assert(precheck()[0].message.includes("logic.total"))
data[logicPath]=data[logicPath].replace('"value":1','"source":"total"')
assert.deepEqual(precheck(),[])
data[logicPath]='invalid'
assert.equal(precheck().length,1)
assert.equal(precheck()[0].source,'游戏逻辑')
data[aiPath]='{}'
assert.equal(precheck().length,2)
