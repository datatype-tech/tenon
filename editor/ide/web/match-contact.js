import {tr,el,btn,span} from './core.js'
import {choice,field} from './rig-input.js'
import {unique} from './match-data.js'
import {toeEditor,unbindToe,updateToes} from './toe-editor.js'
import {outlineEditor} from './sole-editor.js'
import {initialOutline} from './sole-data.js'
import {surfaceFields} from './match-surface.js'

/** Only offer independent upper leg, knee and ankle chains under the motion root. */
export function feet(v,data=v.data){
    const nodes=v.pose?.nodes??[]
    const names=unique(nodes)
    const index=new Map(nodes.map((node,i)=>[node.name,i]))
    const top=i=>nodes[nodes[i]?.parent]?.parent
    const used=(data.plant?.feet??[]).map(name=>top(index.get(name)))
    function under(i,root){
        for(let j=0;i>=0&&j<nodes.length;j++,i=nodes[i].parent)if(i===root)return true
        return false
    }
    return names.filter(name=>{
        const i=top(index.get(name)),root=index.get(data.root)
        return i!==root&&under(i,root)&&!used.some(j=>under(i,j)||under(j,i))
    }).sort((a,b)=>Number(/foot|ankle/i.test(b))-Number(/foot|ankle/i.test(a)))
}

export function contactFields(v,box){
    const p=v.data.plant
    if(v.data.inPlace===false){
        box.append(span(tr('开启原地播放后可添加落脚点。','Enable in-place playback to add foot contacts.'),'small muted'))
        return
    }
    const available=feet(v)
    if(!p||p.feet.length<8){
        choice(box,tr('添加落脚点','Add contact'),[['',tr('选择脚踝','Choose ankle')],...available],'',name=>{
            if(name)v.edit(d=>{d.plant??={feet:[]};d.plant.feet.push(name)})
        })
    }
    if(!p)return
    for(const [i,name] of p.feet.entries()){
        const row=el('div','row rig-item')
        const pick=btn('Crosshair',tr('定位脚踝 ','Locate ankle ')+name,()=>v.pick(v.pose.nodes.findIndex(n=>n.name===name)),name,'fill',14)
        row.append(pick,btn('X',tr('移除落脚点 ','Remove contact ')+name,()=>v.edit(d=>{
            d.plant.feet.splice(i,1)
            unbindToe(d.plant,name)
            if(!d.plant.feet.length)delete d.plant
        }),'','tiny',14))
        box.append(row)
    }
    for(const [key,title,def,lo,hi] of [
        ['touch',tr('着地高度 m','Plant height (m)'),.008,0,1],['lift',tr('离地高度 m','Lift height (m)'),.028,0,1],
        ['speed',tr('着地速度 m/s','Plant speed (m/s)'),.55,0,20],['reach',tr('修正上限 m','Max correction (m)'),.1,.001,2],
        ['pelvis',tr('骨盆下移 m','Hip drop (m)'),.06,0,.5],['fade',tr('过渡时间 s','Transition (s)'),.045,0,1]
    ])field(box,title,p[key]??def,n=>v.edit(d=>{d.plant[key]=n}),[lo,hi,'any'])
    const modes=[['0',tr('单平面','Single plane')],['1',tr('五点','Five points')],['2',tr('自定义轮廓','Custom outline')]]
    choice(box,tr('脚底采样','Sole sampling'),modes,p.sole?.points?2:p.sole?1:0,value=>v.edit(d=>{
        if(value==='2')d.plant.sole={points:initialOutline(d.plant.sole)}
        else if(value==='1')d.plant.sole={}
        else{delete d.plant.sole;delete d.plant.toes}
    }))
    if(p.sole?.points)outlineEditor(v,box,p.sole.points)
    else if(p.sole)for(const [key,title,def] of [
        ['toe',tr('脚踝至前掌 m','Toe length (m)'),.16],['heel',tr('脚踝至脚跟 m','Heel length (m)'),.07],
        ['width',tr('鞋底全宽 m','Full sole width (m)'),.10]
    ])field(box,title,p.sole[key]??def,n=>v.edit(d=>{d.plant.sole[key]=n}),[.01,.5,'any'])
    if(p.sole)toeEditor(v,box,p)
    if(p.sole)box.append(btn('Scan',tr('近看脚底','Frame soles'),()=>focusFeet(v),tr('近看脚底','Frame soles'),'solid',14))
    box.append(span(tr('绿环表示着地，橙环表示松开。滑移只统计连续完全着地的帧。','Green marks planted feet and orange marks release. Slip is measured only between fully planted frames.'),'small muted'))
    box.append(span(summary(v.pose?.plant),'mono small match-contact'))
    surfaceFields(v,box)
}

/** Frame the complete shoe envelopes, including the ground beneath lifted probes. */
function focusFeet(v){
    if(!v.valid||!v.pose.plant?.feet.length)return
    const points=v.pose.plant.feet.flatMap(f=>{
        const shoe=[v.pose.nodes[f.node].position]
        for(const [x,y,z,h] of f.probes??[]){
            shoe.push([x,y,z])
            if(h!==-2)shoe.push([x,h,z])
        }
        return shoe
    })
    const axis=i=>points.map(p=>p[i])
    const target=[0,1,2].map(i=>(Math.min(...axis(i))+Math.max(...axis(i)))/2)
    const radius=Math.max(.22,...points.map(p=>Math.hypot(...p.map((n,i)=>n-target[i]))))
    const pos=[2.05,1.32,2.62].map((n,i)=>target[i]+radius*n)
    v.pause(false)
    if(!v.overlay)v.pick(v.pose.plant.feet[0].node)
    v.camera={pos,target,fov:43}
    v.preview.render()
}

function summary(data){
    const mm=n=>(1000*n).toFixed(2)
    if(!data)return ''
    const slip=data.samples+tr(' 帧 · ',' frames · ')+mm(data.before)+' → '+mm(data.after)+' mm'
    const hits=data.feet.flatMap(f=>f.probes??[]).filter(p=>p[3]!==-2)
    if(!hits.length)return slip
    const low=Math.min(...hits.map(p=>p[1]-p[3]))
    const depth=low<-.00001?tr('穿透 ','Penetration '):tr('净空 ','Clearance ')
    return slip+' · '+hits.length+tr(' 点 · ',' hits · ')+depth+mm(Math.abs(low))+' mm'
}

/** Update the readout in place without rebuilding fields while replaying a sequence. */
export function contactStats(data){
    updateToes(data)
    const out=document.querySelector('.match-contact')
    if(out)out.textContent=summary(data)
}
