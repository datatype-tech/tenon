import {el,span,tr} from './core.js'
import {choice,field} from './rig-input.js'
import {unique} from './match-data.js'

/** Changing the foot list must also remove any orphaned toe bindings. */
export function unbindToe(plant,name){
    if(!plant.toes)return
    plant.toes=plant.toes.filter(t=>t.foot!==name)
    if(!plant.toes.length)delete plant.toes
}

/** Offer named direct children only. Preserve a broken binding so it can
 * still be removed after the artist changes the skeleton.
 */
export function toeEditor(v,box,p){
    const nodes=v.pose?.nodes??[],names=new Set(unique(nodes))
    for(const foot of p.feet){
        const tip=nodes.findIndex(n=>n.name===foot)
        const selected=p.toes?.find(t=>t.foot===foot)
        const children=tip<0?[]:nodes.filter(n=>n.parent===tip&&names.has(n.name)).map(n=>n.name)
        if(!children.length&&!selected)continue
        if(selected&&!children.includes(selected.joint))children.push(selected.joint)
        const options=[['',tr('跟随动画','Use animation')],...children]
        choice(box,tr('脚趾 · ','Toe · ')+foot,options,selected?.joint??'',joint=>v.edit(d=>{
            unbindToe(d.plant,foot)
            if(joint)(d.plant.toes??=[]).push({foot,joint,limit:selected?.limit??35})
        }))
        if(!selected)continue
        const target=tr('弯曲上限 ° · ','Bend limit ° · ')+foot
        field(box,target,selected.limit??35,n=>v.edit(d=>{
            d.plant.toes.find(t=>t.foot===foot).limit=n
        }),[.01,60,'any'])
        const status=el('div','row sole-angle')
        const readout=span('','mono small')
        readout.dataset.toeAngle=foot
        status.append(span(selected.joint,'small truncate fill'),readout)
        box.append(status)
    }
    updateToes(v.pose?.plant)
}

/** Report measured and requested values separately during a contact fade. */
export function updateToes(plant){
    for(const row of document.querySelectorAll('[data-toe-angle]')){
        const item=plant?.feet.find(f=>f.name===row.dataset.toeAngle)
        row.textContent=item?.bendTarget===undefined?tr('跟随动画','Animated'):
            tr('当前 ','Now ')+item.bend.toFixed(1)+'° · '+tr('目标 ','Target ')+item.bendTarget.toFixed(1)+'°'
    }
}
