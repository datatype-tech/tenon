import {act,api,state as S,source,base,file,join,tabFor,dirty,toast,textOf} from './core.js'
import {confirm,ask} from './dialogs.js'
import {selected} from './selection.js'
import {propose} from './changes.js'
import {shared,targets,channels,users,materials} from './surface-data.js'
import {suffix,encodeAsset,readAsset,rebase,linkedSource,linkedPath} from './surface-asset.js'

export function savedAsset(path){
    return readAsset(tabFor(path)?.saved??source(path),path)
}
export function valuesFor(view,n){
    const path=linkedPath(view,n)
    if(!path)return channels(n.values)
    return rebase(savedAsset(path),path,view.path)
}

export async function createMaterial(folder='',from='',props={color:[.62,.59,.54],roughness:.42},idea='Finish'){
    if(folder!=='assets'&&!folder.startsWith('assets/'))folder='assets'
    const prefix=join(folder,idea)
    let path=prefix+suffix,n=1
    while(file(path))path=prefix+(n++)+suffix
    path=await ask('新建材质文件',path,'保存在已有的 assets 子目录中，使用 .material.json 后缀','创建',
        [folder.length+1,path.length-suffix.length])
    if(!path)return false
    if(!path.startsWith('assets/')||!path.endsWith(suffix)||base(path)===suffix)
        throw Error('请填写 assets 下的 .material.json 文件名')
    if(file(path))throw Error('同名资源已存在 · '+path)
    const data=from?rebase(props,from,path):props
    const text=encodeAsset(data,path)
    await api('create',{path,text,folder:false})
    await act.refresh()
    await act.open(path,'visual')
    return true
}

// Resolve the target again after any pending field changes. Save just the
// material tab with explicit consent, leaving unrelated edits in memory.
export async function useMaterial(path,target,onlyDeclaration=false){
    const previous=S.scene
    if(!previous)throw Error('请先打开需要绑定材质的关卡')
    const ids=onlyDeclaration?[]:target?[target]:selected(previous)
    const tab=tabFor(path)
    if(tab?.conflict)throw Error('请先解决材质文件版本冲突')
    if(dirty(tab)){
        readAsset(textOf(tab),path)
        if(!await confirm('保存材质','其他引用 '+base(path)+' 的关卡也会使用这次修改。','保存并继续'))return
        if(!await act.save(false,tab)||dirty(tab))return
    }
    savedAsset(path)
    if(S.tab?.path!==previous.path||S.tab.mode==='source')await act.open(previous.path,'visual')
    const t=S.tab
    if(t?.path!==previous.path||!t.editable||!await act.flushScene([t]))return
    if(S.tab!==t)return
    if(S.scene?.path!==t.path||textOf(t)!==S.scene.input||S.scene.stale){
        if(!await act.ensureScene(t,{force:true}))throw Error('请先修正当前关卡')
    }
    const scene=S.scene
    if(S.tab!==t||scene?.path!==previous.path||textOf(t)!==scene.input)return
    if(!onlyDeclaration&&(!ids.length||ids.length!==targets(scene,ids).length))
        throw Error('请选择可绑定的几何体或导入模型，关联的预制体需先解除关联')
    const {text,name}=linkedSource(scene,path,ids)
    const ok=await propose(view=>{
        if(view!==scene||view.text!==view.input)throw Error('场景已更新，请重新绑定')
        return text
    },onlyDeclaration?name:ids)
    if(ok)toast(onlyDeclaration?'已定位材质声明 · '+name:'已绑定 '+base(path)+' · Ctrl Z 撤销')
}
export function usage(path){
    const scene=S.scene
    if(!scene)return []
    return materials(scene).filter(n=>shared(n)&&n.values.material_file&&linkedPath(scene,n)===path)
        .flatMap(n=>users(scene,n.name))
}
