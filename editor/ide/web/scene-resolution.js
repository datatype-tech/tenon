import {tr,state as S,act,$,api,textOf,log} from './core.js'

/** Give the user a pickable frame before rendering the configured inspector resolution.
 * Refresh only pixels and hit IDs. The property editor can contain uncommitted changes.
 * @param current Checks the initiating tab and scene revision.
 * @param prepare Decodes the engine's compressed object-ID layer.
 */
export function refine(view,tab,data,current,prepare,paint){
    const width=S.settings.preview
    const valid=()=>current()&&S.scene===view&&!view.stale&&S.tab===tab&&tab.mode!=='source'&&
        S.settings.preview===width&&view.input===textOf(tab)
    clearTimeout(view.detailTimer)
    view.detailTimer=setTimeout(async()=>{
        if(!valid())return
        try{
            const fine=await api('scene',{...data,width})
            if(!valid()||fine.text!==view.text)return
            await prepare(fine)
            if(!valid())return
            const a=view.model.entities,b=fine.model.entities
            if(a.length!==b.length||a.some((n,i)=>n.name!==b[i].name||n.handle!==b[i].handle||
                n.objectId!==b[i].objectId))return
            const image=new Image()
            image.src=fine.photo
            await image.decode()
            if(!valid())return
            for(const key of ['photo','cols','rows','pixels'])view[key]=fine[key]
            for(const key of ['width','height'])view.model[key]=fine.model[key]
            view.pendingDetail=false
            $('photo').src=view.photo
            paint(view)
            act.metrics()
        }catch(e){
            if(valid())log(tr('保留快速预览 · ','Keeping quick preview · ')+e.message,'warn','TML')
        }
    },550)
}
