import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {duplicate,erase,moveBranches,unwrap,wrap} from '../../editor/ide/web/branches.js'
import {localMatrix,decompose} from '../../editor/ide/web/affine.js'

const folder=mkdtempSync(join(tmpdir(),'tenon-group-'))
const path=join(folder,'Stage.tnm')
function read(text){
    writeFileSync(path,text)
    const nodes=JSON.parse(execFileSync(process.argv[2],['edit',path,'--outline'],{encoding:'utf8'}))
    return {text,nodes,entries:new Map(nodes.map(n=>[n.name,n])),prefabs:{owners:{},links:[]}}
}
try{
    const view=read('level Stage { # 🏮 廊桥\n'+
        '  entity Room { type=group;\n'+
        '    entity Snow { type=material; color=1,1,1; }\n'+
        '    entity Statue { type=box; material=Snow; pos=1,0,0; }\n'+
        '    entity Stand { type=box; material="Snow"; sibling=$Statue; clip="$Statue"; }\n'+
        '  } # keep this\n'+
        '  entity Stand1 { type=box; sibling=$Statue; }\n'+
        '  entity Left { type=group; pos=-3,2,1; } entity Right { type=group; pos=1,4,1; }\n'+
        '}\n')
    const copies=[]
    const twin=read(duplicate(view,['Room','Stand1'],copies,'Studio'))
    assert.deepEqual(copies,['Studio','Stand3'])
    assert.equal(twin.entries.get('Stand2').parent,'Studio')
    assert.equal(twin.entries.get('Statue1').values.material,'Snow1')
    assert.equal(twin.entries.get('Stand2').values.material,'Snow1')
    assert.equal(twin.entries.get('Stand2').values.clip,'$Statue')
    assert.equal(twin.entries.get('Stand3').values.sibling,'$Statue1')
    assert.equal(twin.entries.get('Stand1').values.sibling,'$Statue')
    assert(twin.text.startsWith('level Stage { # 🏮 廊桥'))
    assert(twin.text.includes('} # keep this\n  entity Studio'))
    assert.throws(()=>duplicate(view,['Room','Statue'],[]),/子实体/)
    assert.throws(()=>duplicate(view,['Room'],[],'Snow'),/已存在/)
    assert.throws(()=>moveBranches(view,['Room'],'Statue',false),/下级实体/)
    assert.throws(()=>erase(view,['Game']),/根实体/)
    const moved=read(moveBranches(twin,copies,'Right',false))
    assert.equal(moved.entries.get('Studio').parent,'Right')
    assert.equal(moved.entries.get('Stand3').parent,'Right')
    const single=read(erase(moved,copies))
    assert.equal(single.nodes.length,view.nodes.length)
    const group=read(wrap(view,['Right','Left'],'Branch'))
    assert.deepEqual(group.entries.get('Branch').values.pos,[-1,3,1])
    assert.deepEqual(group.entries.get('Left').values.pos,[-2,-1,0])
    const ids=[],restored=read(unwrap(group,'Branch',ids))
    assert.deepEqual(ids,['Left','Right'])
    for(const name of ids)assert.deepEqual(restored.entries.get(name).values,view.entries.get(name).values)
    const pair=read(wrap(view,['Statue','Stand'],'Pair'))
    assert.deepEqual(pair.entries.get('Stand').values.pos,[-.5,0,0])
    assert.doesNotThrow(()=>read(unwrap(pair,'Pair',[])))
    view.prefabs.owners.Snow='Room'
    assert.throws(()=>duplicate(view,['Room'],[]),/预制体/)
    view.prefabs.links.push({entity:'Left'})
    assert.throws(()=>wrap(view,['Left','Right'],'Joined'),/预制体/)
}finally{
    rmSync(folder,{recursive:true,force:true})
}

/** Compare with independently composed rotations and translations, including
 * negative scale, singular orientations and non-representable shear. */
function mul(a,b){
    return a.map((_,i)=>{
        const j=i-i%4,k=i%4
        return a[j]*b[k]+a[j+1]*b[4+k]+a[j+2]*b[8+k]+(k===3?a[j+3]:0)
    })
}
function compose({pos,rot,size}){
    const [x,y,z]=rot.map(n=>n*Math.PI/180),s=Math.sin,c=Math.cos
    const m=[size[0],0,0,0,0,size[1],0,0,0,0,size[2],0]
    const rx=[1,0,0,0,0,c(x),-s(x),0,0,s(x),c(x),0]
    const ry=[c(y),0,s(y),0,0,1,0,0,-s(y),0,c(y),0]
    const rz=[c(z),-s(z),0,pos[0],s(z),c(z),0,pos[1],0,0,1,pos[2]]
    return mul(mul(mul(rz,ry),rx),m)
}
const parent=compose({pos:[1,-2,5],rot:[31,8,12],size:[2,-.8,1]})
for(const y of [-180,-90,-70,0,40,90,119])for(const k of [1,-1]){
    const local=compose({pos:[-5,0,1.2],rot:[28,y,41],size:[2,k,.27]})
    const result=compose(decompose(localMatrix(parent,mul(parent,local))))
    assert.ok(Math.max(...local.map((n,i)=>Math.abs(n-result[i])))<1e-8)
}
assert.throws(()=>decompose([1,.3,0,0,0,1,0,0,0,0,1,0]),/剪切/)
assert.throws(()=>localMatrix(Array(12).fill(0),parent),/缩放过小/)
