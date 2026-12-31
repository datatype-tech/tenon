import {tr,act,el,span,btn} from './core.js'
import {rounded} from './rig-data.js'
import {choice,axes,field,weight,toggle} from './rig-input.js'
import {skeleton,pins,prune} from './rig-paths.js'

const units=n=>n===0?'0':String(+n.toPrecision(4))

/** Values are in the solver root parent's coordinate system. Models can use arbitrary units. */
export function displayFit(node,pose,body){
    const fit=pose.body
    node.hidden=!fit||!body
    if(node.hidden)return
    node.classList.toggle('warning',fit.peak>(body.tolerance??.0005))
    node.textContent=fit.iterations+tr(' 次迭代  ·  最大误差 ',' iterations  ·  Max error ')+units(fit.peak)+tr('  ·  根位移 ','  ·  Root offset ')+units(fit.shift)
}

function update(v,fn,paths=false){
    const data=structuredClone(v.data)
    fn(data.body,data.controls[v.selected])
    if(paths)prune(data,v.pose.nodes)
    v.update(data)
}

/** Only terminal effectors may preserve their incoming orientation. */
export function pinFields(box,v,c){
    const nodes=v.pose?.nodes
    if(!nodes)return
    const graph=skeleton(nodes),items=pins(v.data)
    const list=graph.choices(v.data,c)
    choice(box,tr('目标骨骼','Target bone'),list,c.bone,bone=>update(v,(_,p)=>{p.bone=bone},true))
    const lock=toggle(box,tr('锁定朝向','Lock orientation'),!!c.lock,enabled=>v.edit(p=>{p.lock=enabled}))
    lock.disabled=!c.lock&&!graph.terminal(c.bone,items)
    if(lock.disabled)lock.title=tr('此关节上还有其他目标','Another target uses this joint')
    const parent=nodes.find(n=>n.name===c.bone)?.parent
    const pole=toggle(box,tr('指定弯曲','Define bend'),!!c.pole,enabled=>v.edit(p=>{
        if(enabled)p.pole=nodes[parent].position.map(rounded)
        else delete p.pole
    }))
    pole.disabled=!c.pole&&!nodes[parent]
    if(c.pole)axes(box,tr('弯曲参考点','Pole target'),c.pole,p=>v.edit(x=>{x.pole=p}))
}

/** Rotation limits are signed local components measured from the animated pose. */
function components(box,v,item,i){
    const keys=['X','Y','Z']
    const count=item.min?keys.filter((_,j)=>item.min[j]!==item.max[j]):[]
    const mode=!item.min?'sphere':!count.length?'locked':count.length===1?count[0]:'box'
    const modes=[['sphere',tr('总转角','Total angle')],['box',tr('逐轴','Per axis')],...keys.map(k=>[k,k+tr(' 轴铰链',' hinge')]),['locked',tr('全部锁定','Fully locked')]]
    choice(box,tr('自由度','Degrees of freedom'),modes,mode,kind=>update(v,b=>{
        const l=b.limits[i]
        if(kind==='sphere'){delete l.min;delete l.max;return}
        const range=keys.map(k=>(kind==='box'||kind===k)?(l.angle||180):0)
        l.min=range.map(n=>-n)
        l.max=range
    }))
    if(item.min){
        const set=key=>p=>update(v,b=>{b.limits[i][key]=p})
        axes(box,tr('下限 °','Min °'),item.min,set('min'),[-180,0,'any'])
        axes(box,tr('上限 °','Max °'),item.max,set('max'),[0,180,'any'])
        box.append(span(tr('相对输入姿势的局部旋转向量。上下限都为 0 时锁定该轴。','Local rotation vector relative to the input pose. Set both limits to 0 to lock an axis.'),'small muted'))
    }
}

function limits(box,v,all){
    const body=v.data.body
    const existing=body.limits??[]
    box.append(span(tr('关节限制 · ','Joint limits · ')+existing.length,'small muted'))
    const index=all.includes(v.limit)?v.limit:existing[0]?.bone??body.root
    const options=all.map(name=>[name,name+(existing.some(l=>l.bone===name)?'  •':'')])
    choice(box,tr('限制关节','Limit joint'),options,index,bone=>{v.limit=bone;act.drawInspector()})
    const i=existing.findIndex(l=>l.bone===index)
    if(i<0){
        box.append(btn('Plus',tr('添加关节限制','Add joint limit'),()=>update(v,b=>{
            b.limits??=[]
            b.limits.push({bone:index,angle:90,stiffness:0})
        }),tr('添加限制','Add limit'),'solid action',14))
        return
    }
    const l=existing[i]
    field(box,tr('最大转角 °','Max angle °'),l.angle??180,angle=>update(v,b=>{b.limits[i].angle=angle}),[0,180,'any'])
    weight(box,tr('关节刚度','Stiffness'),l.stiffness??0,n=>update(v,b=>{b.limits[i].stiffness=n}))
    components(box,v,l,i)
    box.append(btn('Trash2',tr('移除关节限制','Remove joint limit'),()=>update(v,b=>{
        b.limits.splice(i,1)
        if(!b.limits.length)delete b.limits
    }),tr('移除限制','Remove limit'),'solid action',14))
}

/** Keep all solver settings and joint edits in the asset's existing undo history. */
export function bodyFields(box,v){
    const body=v.data.body
    const nodes=v.pose?.nodes
    if(!nodes)return
    const graph=skeleton(nodes)
    const roots=graph.roots(pins(v.data))
    choice(box,tr('求解根','Solver root'),roots,body.root,root=>update(v,b=>{b.root=root},true))
    field(box,tr('位移上限','Max offset'),body.travel??0,n=>update(v,b=>{b.travel=n}),[0,1e6,'any'])
    weight(box,tr('根牵引','Root pull'),body.pull??.2,n=>update(v,b=>{b.pull=n}))
    field(box,tr('最大迭代','Max iterations'),body.iterations??24,n=>update(v,b=>{b.iterations=n}),[1,64,1])
    field(box,tr('容差','Tolerance'),body.tolerance??.0005,n=>update(v,b=>{b.tolerance=n}),[1e-7,1,'any'])
    let all
    try{all=graph.joints(v.data)}catch(e){box.append(span(e.message,'small muted'));return}
    limits(box,v,all)
    box.append(span(tr('所有目标在普通控制之后联合求解。移动求解根或更换目标时会移除路径外的限制。','Targets solve together after regular controls. Moving the root or changing targets removes limits outside their paths.'),'small muted'))
}
