import {state as S,tr} from './core.js'
import {ask} from './dialogs.js'
import {shared,primitive} from './surface-data.js'
import {valuesFor} from './surface-files.js'
import {constantFields,nodeRef,surfaceFields,surfaceTitle} from './logic-surface.js'

/** Offer connected material inputs from the current level, including inherited constants.
 * Manual entry keeps rules editable even if the target belongs to another streaming region.
 */
function choices(key,current){
    const list=new Map(surfaceFields)
    const view=S.scene,entity=view?.entries?.get(key)
    const target=primitive(entity)&&entity.values.material?view.entries.get(entity.values.material):entity
    if(shared(target)||primitive(target)){
        try{
            for(const field of constantFields(valuesFor(view,target)))list.set(field,surfaceTitle(field))
        }catch{
            /** An unfinished material should not disable editing of existing rules. */
        }
    }
    if(nodeRef(current)&&!list.has(current))list.set(current,surfaceTitle(current))
    list.set('custom',tr('按名称绑定节点…','Bind a named node…'))
    return list
}

export function materialParameter(field,options,v,n){
    const label=tr('材质参数','Parameter')
    const menu=field(options,label,'field',choices(n.key,n.field),n.field,async value=>{
        menu.value=n.field
        if(value==='custom'){
            const old=nodeRef(n.field)?n.field.slice(5):''
            const name=await ask(tr('材质节点','Material node'),old,
                tr('数值节点填名称，如 Power。颜色节点还需通道，如 Hue.r、Hue.g 或 Hue.b。',
                    'Use Power for a scalar or Hue.r, Hue.g or Hue.b for a color channel.'))
            if(name===null)return
            value='node.'+name
            if(!nodeRef(value))throw Error(tr('请填写有效的材质节点名称和通道。','Enter a valid material node and channel.'))
        }
        v.edit(n.id,{field:value})
    })
}
