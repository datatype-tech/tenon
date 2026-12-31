import {tr} from './project-language.js'

/** Named sets are local to a film. Each member names one scene entity or material declaration. */
export function collections(rows=[]){
    const map=new Map()
    let total=0
    if(!Array.isArray(rows)||rows.length>128)throw Error(tr('最多支持 128 个材质集合','At most 128 material collections'))
    for(const [i,row] of rows.entries()){
        const fail=()=>{throw Error(tr('材质集合无效或名称重复 · ','Invalid or repeated collection · ')+(i+1))}
        if(!Array.isArray(row)||row.length!==2)fail()
        const [name,items]=row,key='@'+name
        if(typeof name!=='string'||!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)||map.has(key))fail()
        if(!Array.isArray(items)||items.length<1||items.length>256||new Set(items).size!==items.length)fail()
        if(items.some(item=>typeof item!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(item)||item.length>4096))fail()
        total+=items.length
        if(total>4096)fail()
        map.set(key,items)
    }
    return map
}

export function members(map,name){
    if(!name.startsWith('@'))return [name]
    const targets=map.get(name)
    if(!targets)throw Error(tr('找不到材质集合 · ','Unknown material collection · ')+name)
    return targets
}

/** Rename all dependent tracks with the set. A referenced set must stay until those tracks are removed. */
export function updateCollection(g,before,name,items){
    const rows=g.collections??=[]
    const index=rows.findIndex(row=>row[0]===before)
    const tracks=(g.properties||[]).filter(row=>row[0]==='@'+before)
    if(name===null){
        if(tracks.length)throw Error(tr('请先删除集合的属性轨道','Remove the collection tracks first'))
        if(index>=0)rows.splice(index,1)
        if(!rows.length)delete g.collections
    }else{
        if(index===-1)rows.push([name,items])
        else rows[index]=[name,items]
        for(const row of tracks)row[0]='@'+name
    }
    return collections(g.collections)
}
