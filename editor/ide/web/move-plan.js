import {content} from './move-content.js'

const ext=path=>path.split('/').at(-1).split('.').at(-1)
const category=path=>/^(assets|sources|prefabs)\//.exec(path)?.[1]||''
const canonical=path=>path.normalize().toLowerCase()
const within=(path,root)=>path===root||path.startsWith(root+'/')
const moduleFile=/^(?!std(?:\/|\.bid$)|tenon\/)(?:[a-zA-Z_]\w*\/)*[a-zA-Z_]\w*\.bid$/
const fixed=['assets','prefabs','sources','bid.mod','main.bid','tenon.imports','tenon.stream','tenon.workers','tenon.assets']
export function plan(items,from,to,host){
    const paths=new Map(items.map(f=>[f.path,f]))
    const item=paths.get(from)
    if(!item||!host.valid(to)||fixed.includes(from)||fixed.includes(to))throw Error('无效的移动路径')
    if(item.original)throw Error('请先在项目库里创建工程副本')
    if(within(to,from))throw Error('不能移入自身或子目录')
    if(item.kind!=='dir'&&ext(from)!==ext(to))throw Error('请保留文件扩展名')
    if(category(from)!==category(to)||category(from)==='prefabs')
        throw Error('请在同一资源根目录内移动。预制体改名需要本机 SDK')
    const parent=to.split('/').slice(0,-1).join('/')
    if(parent&&paths.get(parent)?.kind!=='dir')throw Error('请先创建目标目录')
    const moves=new Map(),patches=new Map(),warnings=new Set(),basenames=new Set()
    const names=new Set(),revisions=new Map()
    const reserved=new Set(['std','bid_packages','assets','prefabs','sources','tenon'])
    const manifest=paths.get('bid.mod')
    if(manifest)for(const m of host.text(manifest).matchAll(/^[ \t]*require\s+(\w+)\s+/gm))reserved.add(m[1])
    function mainPackage(path){
        const parts=path.split('/')
        if(reserved.has(parts[0].replace(/\.bid$/,'')))return false
        for(let i=1;i<parts.length;i++)if(paths.has(parts.slice(0,i).join('/')+'/bid.mod'))return false
        return true
    }
    let scripts=false
    for(const entry of items){
        const path=entry.path
        revisions.set(path,entry.stamp)
        let target=path
        if(within(path,from)){
            target=to+path.slice(from.length)
            if(entry.original||!host.valid(target))throw Error('不能移动 · '+path)
            if(entry.kind==='script'){
                if(!mainPackage(path)||!mainPackage(target))throw Error('仅支持移动主工程中的本地 Bid 模块')
                if(!moduleFile.test(target))throw Error('Bid 模块名和目录要用字母、数字与下划线，并以字母或下划线开头')
                scripts=true
            }
            if(entry.kind!=='dir')basenames.add(path.split('/').at(-1))
            moves.set(path,target)
        }
        if(names.has(canonical(target)))throw Error('名称冲突 · '+target)
        names.add(canonical(target))
    }
    const assets=category(from)==='assets',sources=category(from)==='sources'
    const move=path=>moves.get(path)??path
    const view={...host,paths,move,mainPackage,scripts,assets,sources,basenames,warnings,sites:0}
    if(['assets/tenon.graphics.json','assets/tenon.hud.json','assets/tenon.controls.json'].includes(from))
        warnings.add('移动配置文件后，游戏将停止自动读取该配置。')
    if(['assets/Atrium.tnm','assets/Stage.tnm','assets/Rehearsal.tnm','assets/Courier.tnam'].includes(from))
        warnings.add('预编译的模板使用固定文件名。移动后可单独试玩关卡，完整游戏需在本机 SDK 重新编译。')
    if(assets||sources||scripts)for(const file of items){
        try{
            const patch=content(view,file)
            if(!patch)continue
            if(patch.text!==undefined&&!file.editable)throw Error('需要修改只读文本文件')
            patches.set(file.path,patch)
        }catch(e){throw Error(file.path+' · '+e.message)}
    }
    return {from,to,revisions,moves,patches,warnings,sites:view.sites}
}
export function checkRevision(entries,revisions){
    if(entries.length!==revisions.size||entries.some(e=>!revisions.has(e.path)||revisions.get(e.path)!==e.stamp))
        throw Error('工程已有新的修改，请刷新后重新预览')
}
