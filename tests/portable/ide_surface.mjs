import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {users,targets,modelSlots,channels,materials,alphaValue,surfaceSource,fresh,same,validate} from '../../editor/ide/web/surface-data.js'
import {toHex,fromHex,finishes} from '../../editor/ide/web/surface-library.js'
import {readAsset,rebase,encodeAsset,linkedSource} from '../../editor/ide/web/surface-asset.js'
import {studio} from '../../editor/ide/web/surface-studio.js'
import {layerFiles} from './surface_layers.mjs'
import {instances} from './surface_params.mjs'
import {variants} from './surface_variants.mjs'
import {textureLinks} from './surface_links.mjs'
import {paint} from './paint.mjs'

const folder=mkdtempSync(join(tmpdir(),'tenon-surface-'))
const path=join(folder,'Stage.tnm')
function read(text){
    writeFileSync(path,text)
    const nodes=JSON.parse(execFileSync(process.argv[2],['edit',path,'--outline'],{encoding:'utf8'}))
    return {text,nodes,entries:new Map(nodes.map(n=>[n.name,n])),prefabs:{owners:{},links:[]}}
}
const value=(view,key)=>view.entries.get(key).values
try{
    layerFiles()
    paint(read)
    variants(read)
    textureLinks(read)
    const view=read('level Stage { # 🎨 雪景\r\n'+
        '    entity Snow { type=material; color=1,1,1; roughness = 0.76 ; weather="clear"; }\n'+
        '    entity North { type=bevel; pos=3,0,0; material=Snow; }\n'+
        '    entity South { type=cylinder; material="Snow"; }\n'+
        '    entity Meadow {color=[0,0.8,0]; type=plane;\n        roughness=0.2;\n'+
        '        albedo_map="grass.jpg"; # 玩家 🎲\n        tag="不可删除"; }\n'+
        '    entity Moss { type=material; color=0.3,0.4,0.1; }\n'+
        '    entity Statue { type=model; src="bust.glb"; opacity_map="alpha.png"; opacity_material=0; }\n'+
        '    entity Mist { type=sky; }\n'+
        '    entity Surface1 { type=group; }\n}\n')
    assert.deepEqual(materials(view).map(n=>n.name),['Snow','Moss'])
    assert.deepEqual(users(view,'Snow'),['North','South'])
    assert.deepEqual(targets(view,['Snow','Meadow','North','Statue','Mist','Surface1']),['Meadow','North','Statue'])
    assert.equal(fresh(view),'Surface2')
    const snow=channels(value(view,'Snow'))
    const action={source:'Snow',props:snow,objects:['Meadow','North'],mode:'edit'}
    assert.equal(surfaceSource(view,action),view.text)
    assert.equal(surfaceSource(view,{...action,props:{...snow,roughness:.14}}),view.text.replace('0.76','0.14'))
    view.path='assets/levels/Stage.tnm'
    const file='assets/finishes/Stone.material.json'
    const painted=linkedSource(view,file,['Statue'])
    const linked=read(painted.text)
    linked.path=view.path
    instances(read,linked,file)
    assert.equal(value(linked,'Statue').material,'Stone')
    assert.equal(value(linked,'Stone').material_file,'../finishes/Stone.material.json')
    const reused=read(linkedSource(linked,file,['North']).text)
    assert.deepEqual(users(reused,'Stone'),['North','Statue'])
    assert.equal(materials(reused).length,materials(view).length+1)
    const props={color:[1,.2,.6],albedo_map:'stone.png'}
    assert.deepEqual(readAsset(encodeAsset(props,file),file),props)
    assert.equal(rebase(props,file,view.path).albedo_map,'../finishes/stone.png')
    assert.throws(()=>readAsset('{"version":1,"color":1,"color":[0,0,0]}',file),/重复/)
    assert.throws(()=>encodeAsset({normal_map:'../../escape.png'},file),/assets/)
    assert.throws(()=>encodeAsset({normal_map:'/disk.png'},file),/相对路径/)
    assert.throws(()=>readAsset('{"version":2}',file),/version 1/)
    const actor={...action,mode:'bind',objects:['Statue'],slot:0}
    const dressed=read(surfaceSource(view,actor))
    const source=value(view,'Statue')
    assert.deepEqual(value(dressed,'Statue'),{...source,material:'Snow',material_slot:0})
    const all=read(surfaceSource(dressed,{...actor,slot:null}))
    assert.deepEqual(value(all,'Statue'),{...source,material:'Snow'})
    const original=read(surfaceSource(dressed,{...actor,mode:'original'}))
    assert.deepEqual(value(original,'Statue'),source)
    assert.throws(()=>surfaceSource(view,{...actor,slot:.25}),/材质槽/)
    assert.throws(()=>surfaceSource(view,{...actor,mode:'inline'}),/导入模型/)
    const entities=[{handle:1,name:'Model'},{handle:2,name:'Other'},
        {handle:3,parent:1,kind:'group'},{handle:4,parent:3,kind:'model',name:'Hat',properties:{source_slot:0}},
        {handle:5,parent:3,kind:'model',name:'Glass',properties:{source_slot:1,label:'Visor'}},
        {handle:6,parent:2,kind:'model',name:'Mask',properties:{source_slot:1}}]
    const lookup={model:{declarations:3,entities},handles:new Map(entities.map(n=>[n.handle,n]))}
    assert.deepEqual(modelSlots(lookup,['Model','Other']),[[1,['Visor','Mask']]])
    assert.deepEqual(modelSlots(lookup,['Model']),[[0,['Hat']],[1,['Visor']]])
    const bound=read(surfaceSource(view,{...action,mode:'bind'}))
    assert.deepEqual(users(bound,'Snow'),['North','South','Meadow'])
    assert.deepEqual(value(bound,'Meadow'),{type:'plane',material:'Snow',tag:'不可删除'})
    assert(bound.text.includes('# 玩家 🎲'))
    assert(bound.text.includes('level Stage { # 🎨 雪景\r\n'))
    const variant={...action,mode:'variant',name:'Fresh',props:finishes[5][1]}
    const changed=read(surfaceSource(view,variant))
    assert.deepEqual(value(changed,'Fresh'),{type:'material',...variant.props})
    assert.deepEqual(value(changed,'North').pos,[3,0,0])
    assert.deepEqual(value(changed,'Snow'),value(view,'Snow'))
    assert.deepEqual(users(changed,'Fresh'),[...action.objects].reverse())
    assert.deepEqual(users(changed,'Snow'),['South'])
    assert(!changed.text.includes('grass.jpg'))
    const copy=read(surfaceSource(changed,{...variant,source:'Fresh',mode:'inline'}))
    assert.deepEqual(users(copy,'Fresh'),[])
    assert.deepEqual(channels(value(copy,'North')),variant.props)
    assert.equal(value(copy,'Meadow').tag,'不可删除')
    const single=read(surfaceSource(view,{...action,mode:'edit',source:'Meadow',props:finishes[6][1]}))
    assert.deepEqual(channels(value(single,'Meadow')),finishes[6][1])
    const extra=read(surfaceSource(view,{...variant,mode:'new',source:''}))
    assert.deepEqual(value(extra,'Meadow'),value(view,'Meadow'))
    assert.deepEqual(users(extra,'Fresh'),[])
    assert.throws(()=>surfaceSource(view,{...variant,name:'Snow'}),/已存在/)
    assert.throws(()=>surfaceSource(view,{...variant,name:'evil;'}),/名称/)
    assert.throws(()=>surfaceSource(view,{...variant,objects:['Mist']}),/不能/)
    assert.throws(()=>surfaceSource(view,{...variant,objects:Array(65).fill('North')}),/64/)
    assert.throws(()=>surfaceSource(view,{...action,mode:'bind',source:'Moss'}),/声明/)
    assert.throws(()=>surfaceSource(view,{...action,source:'North'}),/未绑定/)
    view.prefabs.owners.North='Surface1'
    assert.deepEqual(targets(view,['North','South']),['South'])
    assert.throws(()=>surfaceSource(view,variant),/预制体/)
    view.prefabs.owners={}
    view.entries.get('Meadow').assignments.color=[1,5]
    assert.throws(()=>surfaceSource(view,variant),/刷新关卡/)
    assert.equal(toHex([0,.5,13]),'#00bcff')
    for(let i=0;i<=255;i++){
        const hex='#'+i.toString(16).padStart(2,'0').repeat(3)
        assert.equal(toHex(fromHex(hex)),hex)
    }
    assert.equal(alphaValue({opacity:.7}),'blend')
    assert.equal(alphaValue({opacity_map:'a.png'}),'mask')
    assert.equal(alphaValue({}),'opaque')
    assert.equal(alphaValue({alpha:'opaque',opacity_map:'a.png'}),'opaque')
    assert.throws(()=>fromHex('foo'),/颜色/)
    for(const invalid of [{extra:1},{opacity_map:'empty.png'},
        {normal_scale:1},{occlusion_strength:0},{occlusion_map:'a.png',occlusion_strength:1.001},
        {normal_map:'n.png',normal_scale:33},{ior:0},{roughness:2},{alpha:'dither'},{scale:NaN},
        {scale:0},{scale:10001},{color:[2,0,0]},{tint:[0,2,0]},{emission:[0,0,10001]},
        {color:[Infinity,0,0]},{tint:1},{emission:[0,0]},{amount:-.1},{pattern:'not-found'},{attenuation_color:[1,2,3]},
        {albedo_map:'bad\nfile'},{albedo_map:'base.jpg',mip_kib:4},{albedo_map:'base.tvt',mip_blocks:257}])
        assert.throws(()=>validate(invalid))
    assert.doesNotThrow(()=>validate({normal_map:'x.tvt',normal_scale:32,occlusion_map:'p.png',occlusion_strength:0}))
    assert.doesNotThrow(()=>validate({albedo_map:'base.tvt',mip_pixels:1024,mip_focus:[0,.5,.75]}))
    assert.doesNotThrow(()=>validate({color:[1,1,1],emission:[0,1,10000],scale:10000}))
    for(const [i,[,data]] of finishes.entries()){
        const scene=read(studio('assets/Stage.tnm',data,['sphere','torus','bevel'][i%3],['sun','night','soft'][i%3],-18,9))
        assert(same(channels(value(scene,'Surface')),data))
        assert.equal(value(scene,'Subject').material,'Surface')
    }
}finally{rmSync(folder,{recursive:true,force:true})}
