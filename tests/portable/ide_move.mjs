import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {checkRevision,plan} from '../../editor/ide/web/move-plan.js'
import {glb} from '../../editor/ide/web/move-media.js'
import {parse} from '../../editor/ide/web/symbols.js'
import {kindOf,valid} from '../../editor/ide/web/archive.js'

const scene='assets/Vestibule.tnm',hud='assets/tenon.hud.json',film='assets/Intro.film.json'
const mesh='assets/Models/Chair.gltf',binary='assets/Models/Chair.glb'
const code='game/main.bid'
const text='// 🌳 "/assets/Cloth/象牙.png"\nprivate var icon="/assets/Cloth/象牙.png";\n'+
    'private var utils=import /* "logic" */ ( "logic" ); // keep import("logic")\n'
const model='{ "asset":{"version":"2.0"},"images":[{"uri":"../Cloth/%E8%B1%A1%E7%89%99.png"},'+
    '{"uri":"data:image/png;base64,AA=="}], "buffers":[{"uri":"Mesh.bin"}],'+
    '"extras":{"serial":123456789123456789123,"uri":"Mesh.bin"}}'
const encode=new TextEncoder()
function pack(source){
    const json=encode.encode(source+' '.repeat((4-encode.encode(source).length%4)%4))
    const out=new Uint8Array(20+json.length+12)
    const header=new DataView(out.buffer)
    for(const [i,v] of [0x46546c67,2,out.length,json.length,0x4e4f534a].entries())header.setUint32(i*4,v,true)
    out.set(json,20)
    out.set([4,0,0,0,66,73,78,0,1,2,3,4],out.length-12)
    return out
}
const map={
    assets:null,'assets/Cloth':null,'assets/Cloth/象牙.png':'','assets/Cloth/cue.ogg':'','assets/Cloth/main.ttf':'',
    'assets/Models':null,'assets/Models/Mesh.bin':'','assets/Stage':null,
    'assets/Ivory.material.json':'{"version":1,"albedo_map":"Cloth/象牙.png"}',
    [mesh]:model,[binary]:pack(model),game:null,'logic.bid':'var i=1;',[code]:text,
    [scene]:'level Vestibule {\n    # 🌟 "Cloth/象牙.png"\n    entity Art { type=plane; albedo_map="Cloth/象牙.png"; }\n}\n',
    [hud]:'{"version":1,"latin":"Cloth/main.ttf","widgets":[{"type":"image","src":"Cloth/象牙.png"},'+
        '{"type":"text","text":"Cloth/象牙.png"}]}',
    [film]:'{ "speech":[[3,"Cloth/cue.ogg",0,1]],"music":[[1,"Cloth/cue.ogg",2,0,1,0,0,true]],'+
        '"captions":[[3,4,"Cloth/cue.ogg",""]] }',
    'tenon.stream':'assets/Cloth/象牙.png\n','tenon.web.html':'{{TENON_ASSET:Cloth/象牙.png}}',
    'tenon.imports':'{"rules":[{"source":"sources/a.png","output":"assets/Cloth/象牙.png"}]}'
}
const folder=mkdtempSync(join(tmpdir(),'tenon-relocation-'))
function outline(path,source){
    const file=join(folder,'Vestibule.tnm')
    writeFileSync(file,source)
    const nodes=JSON.parse(execFileSync(process.argv[2],['edit',file,'--outline'],{encoding:'utf8'}))
    const brush=nodes.find(n=>n.name==='Art')
    return {identifier:nodes[0].identifier,edges:[{value:brush.values.albedo_map,span:brush.spans.albedo_map}]}
}
const entries=Object.entries(map).map(([path,data],i)=>({path,stamp:i,data,
    editable:typeof data==='string',kind:data===null?'dir':kindOf(path)}))
const move=(from,to,extra=[])=>plan(entries.concat(extra),from,to,
    {text:f=>f.data,valid,outline,imports:(p,x)=>parse(p,x).imports})
try{
    const result=move('assets/Cloth','assets/布料')
    const patch=path=>result.patches.get(path).text
    assert.equal(result.moves.size,4)
    assert.equal(result.patches.size,10)
    const ivory='assets/Ivory.material.json'
    assert.equal(JSON.parse(patch(ivory)).albedo_map,'布料/象牙.png')
    const moved=move(ivory,'assets/Stage/Marble.material.json')
    assert.equal(JSON.parse(moved.patches.get(ivory).text).albedo_map,'../Cloth/象牙.png')
    assert.throws(()=>move(ivory,'assets/Ivory.json'),/后缀/)
    checkRevision(entries,result.revisions)
    assert.throws(()=>checkRevision(entries.slice(1),result.revisions),/重新预览/)
    assert.throws(()=>checkRevision(entries.map((e,i)=>i===1?{...e,stamp:9999}:e),result.revisions),/重新预览/)
    assert.equal(patch(scene),map[scene].replace('map="Cloth','map="布料'))
    assert.equal(patch(code),text.replace('icon="/assets/Cloth','icon="/assets/布料'))
    assert.equal(patch(hud),map[hud].replace('latin":"Cloth','latin":"布料').replace('src":"Cloth','src":"布料'))
    assert.equal(patch(film),map[film].replace('Cloth','布料').replace('Cloth','布料'))
    assert.equal(patch(mesh),model.replace('/Cloth/','/'+encodeURIComponent('布料')+'/'))
    assert.deepEqual(result.patches.get(binary).data,pack(patch(mesh)))
    assert.equal(patch('tenon.stream'),'assets/布料/象牙.png\n')
    assert.equal(patch('tenon.web.html'),'{{TENON_ASSET:布料/象牙.png}}')
    assert.equal(JSON.parse(patch('tenon.imports')).rules[0].output,'assets/布料/象牙.png')
    const to=move('logic.bid','game/logic.bid')
    assert.equal(to.patches.get(code).text,text.replace('( "logic" )','( "game.logic" )'))
    assert.equal(to.patches.size,1)
    const next=move(scene,'assets/Stage/Hall.tnm').patches.get(scene).text
    assert.equal(next,map[scene].replace('Vestibule','Hall').replace('map="Cloth','map="../Cloth'))
    assert.equal(move(mesh,'assets/Chair.gltf').patches.get(mesh).text,
        model.replace('../Cloth','Cloth').replace('uri":"Mesh.bin','uri":"Models/Mesh.bin'))
    assert.equal(move('assets/Models','assets/Stage/Models').patches.get(mesh).text,model.replace('../Cloth','../../Cloth'))
    assert.throws(()=>move('assets/Stage','assets/Stage/Inside'),/子目录/)
    assert.throws(()=>move('assets/Stage','assets/models'),/冲突/)
    const prefix='import /*🌿'+'a'.repeat(800)+'*/ (/* "unrelated" */ "logic" // "logic"\n);'
    const imports=move('logic.bid','game/impl.bid',[
        {path:'lib/bid.mod',kind:'config',data:'package other 1.0.0'},
        {path:'lib/game.bid',kind:'script',data:text,editable:true},
        {path:'other.bid',kind:'script',data:prefix,editable:true},
    ])
    assert(!imports.patches.has('lib/game.bid'))
    assert.equal(imports.patches.get('other.bid').text,prefix.replace('"logic" //','"game.impl" //'))
    assert.throws(()=>move('logic.bid','game/foo.bid',[{path:'bid.mod',kind:'config',data:'require game 0.2.0 ext'}]),/本地 Bid/)
    assert.throws(()=>move('logic.bid','game/23.bad.bid'),/模块名/)
    assert.throws(()=>move('assets/Stage','other'),/根目录/)
    assert.throws(()=>move(film,'assets/Stage/Cut.film.json'),/保留/)
    assert.throws(()=>move('assets/Cloth','assets/.hidden'),/无效/)
    assert.throws(()=>move('assets/Cloth','assets/Parts',[{path:'assets/Broken.gltf',data:'{"a":1,"a":2}'}]),/重复/)
    assert.throws(()=>glb(new Uint8Array([0]),()=>''),/GLB/)
}finally{rmSync(folder,{recursive:true,force:true})}
