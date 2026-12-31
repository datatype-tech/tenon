import {tr} from './project-language.js'
import {keys} from './surface-data.js'
import {resource,assetPath,readAsset} from './surface-asset.js'
import {specialize} from './surface-params.js'

/** Capture only material declarations for later checks against unsaved asset edits. */
export function declarations(base,nodes,line){
    const rows=[]
    for(const {name,values,spans,start} of nodes){
        const file=values.material_file,params=values.material_params
        if(file===undefined&&params===undefined)continue
        const at=spans?.material_params?.[0]??spans?.material_file?.[0]??start
        rows.push({name,base,file,params,type:values.type,line:line(at),
            conflict:keys.find(key=>Object.hasOwn(values,key))})
    }
    return rows
}

/** Resolve one copy of each source per diagnostic pass, including in the offline IDE.
 * Missing assets already have a dependency error. Defer files outside the text index to the engine.
 */
export function materialChecks(source){
    const docs=new Map()
    function check({base,file,params,type,conflict}){
        if(type!=='material'||typeof file!=='string')
            throw Error(tr('请在材质声明中引用源文件','Specify a source file on a material declaration'))
        const path=resource(base,file)
        if(!assetPath(path))throw Error(tr('需要 .material.json 文件','Expected a .material.json file'))
        if(conflict)throw Error(tr('不能直接指定参数 · ','Conflicting field · ')+conflict)
        if(params===undefined)return
        if(!docs.has(path)){
            const raw=source(path)
            docs.set(path,typeof raw==='string'?readAsset(raw,path,source):null)
        }
        const parent=docs.get(path)
        if(parent)specialize(parent,params)
    }
    return (file,rows=[])=>{
        const errors=[]
        for(const row of rows){
            try{check(row)}
            catch(e){errors.push({file,line:row.line,level:'error',detail:row.name+' · '+e.message})}
        }
        return errors
    }
}
