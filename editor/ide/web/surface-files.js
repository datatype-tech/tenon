import {tr,act,createAsset,state as S,source,base,dir,file,join,tabFor,dirty,toast,textOf} from './core.js'
import {relative} from './structure.js'
import {specialize} from './surface-params.js'
import {confirm,ask} from './dialogs.js'
import {selected} from './selection.js'
import {propose} from './changes.js'
import {shared,targets,channels,users,materials} from './surface-data.js'
import {suffix,encodeAsset,readAsset,rebase,linkedSource,linkedPath} from './surface-asset.js'

export const savedText=path=>tabFor(path)?.saved??source(path)
export function savedAsset(path){
    return readAsset(savedText(path),path,savedText)
}
export function valuesFor(view,n,state){
    const path=linkedPath(view,n)
    if(!path)return channels(n.values)
    const parent=rebase(savedAsset(path),path,view.path)
    if(state)state.parent=parent
    return specialize(parent,n.values.material_params)
}

export async function createMaterial(folder='',from='',props={color:[.62,.59,.54],roughness:.42},idea='Finish',parent=''){
    if(folder!=='assets'&&!folder.startsWith('assets/'))folder='assets'
    const prefix=join(folder,idea)
    let path=prefix+suffix,n=1
    while(file(path))path=prefix+(n++)+suffix
    path=await ask(tr('新建材质文件','New material file'),path,tr('保存在已有的 assets 子目录中，使用 .material.json 后缀','Save as .material.json in an existing assets folder'),tr('创建','Create'),
        [folder.length+1,path.length-suffix.length])
    if(!path)return false
    if(!path.startsWith('assets/')||!path.endsWith(suffix)||base(path)===suffix)
        throw Error(tr('请填写 assets 下的 .material.json 文件名','Enter a .material.json name under assets'))
    if(file(path))throw Error(tr('同名资源已存在 · ','Asset already exists · ')+path)
    const data=from?rebase(props,from,path):props
    const text=parent?JSON.stringify({version:1,parent:relative(path,parent)},null,2)+'\n':encodeAsset(data,path)
    if(parent)readAsset(text,path,savedText)
    await createAsset({path,text,folder:false})
    await act.refresh()
    await act.open(path,'visual')
    return true
}

/** A child always references its parent's last saved version. */
export async function deriveMaterial(tab){
    if(tab.conflict)throw Error(tr('请先解决材质文件版本冲突','Resolve the material file conflict first'))
    if(dirty(tab)){
        if(!await confirm(tr('保存父材质','Save parent material'),tr('新实例将继承本次修改。','The new instance will inherit these changes.'),
            tr('保存并继续','Save and continue')))return
        if(!await act.save(false,tab)||dirty(tab))return
    }
    savedAsset(tab.path)
    const idea=base(tab.path).slice(0,-suffix.length)+'Variant'
    return createMaterial(dir(tab.path),'',{},idea,tab.path)
}

/** Resolve the target again after any pending field changes. Save just the
 * material tab with explicit consent, leaving unrelated edits in memory. */
export async function useMaterial(path,target,onlyDeclaration=false){
    const previous=S.scene
    if(!previous)throw Error(tr('请先打开需要绑定材质的关卡','Open the target level first'))
    const ids=onlyDeclaration?[]:target?[target]:selected(previous)
    const tab=tabFor(path)
    if(tab?.conflict)throw Error(tr('请先解决材质文件版本冲突','Resolve the material file conflict first'))
    if(dirty(tab)){
        readAsset(textOf(tab),path,savedText)
        if(!await confirm(tr('保存材质','Save material'),tr('其他引用 ','All levels that reference ')+base(path)+tr(' 的关卡也会使用这次修改。',' will inherit these changes.'),tr('保存并继续','Save and continue')))return
        if(!await act.save(false,tab)||dirty(tab))return
    }
    savedAsset(path)
    if(S.tab?.path!==previous.path||S.tab.mode==='source')await act.open(previous.path,'visual')
    const t=S.tab
    if(t?.path!==previous.path||!t.editable||!await act.flushScene([t]))return
    if(S.tab!==t)return
    if(S.scene?.path!==t.path||textOf(t)!==S.scene.input||S.scene.stale){
        if(!await act.ensureScene(t,{force:true}))throw Error(tr('请先修正当前关卡','Fix the current level first'))
    }
    const scene=S.scene
    if(S.tab!==t||scene?.path!==previous.path||textOf(t)!==scene.input)return
    if(!onlyDeclaration&&(!ids.length||ids.length!==targets(scene,ids).length))
        throw Error(tr('请选择可绑定的几何体或导入模型，关联的预制体需先解除关联','Choose meshes or imported models. Unlink prefabs first'))
    const {text,name}=linkedSource(scene,path,ids)
    const ok=await propose(view=>{
        if(view!==scene||view.text!==view.input)throw Error(tr('场景已更新，请重新绑定','Scene updated. Bind again'))
        return text
    },onlyDeclaration?name:ids)
    if(ok)toast(onlyDeclaration?tr('已定位材质声明 · ','Found material declaration · ')+name:tr('已绑定 ','Bound ')+base(path)+tr(' · Ctrl Z 撤销',' · Ctrl Z to undo'))
}
export function usage(path){
    const scene=S.scene
    if(!scene)return []
    return materials(scene).filter(n=>shared(n)&&n.values.material_file&&linkedPath(scene,n)===path)
        .flatMap(n=>users(scene,n.name))
}
