import {tr,act,state as S,api,query,file,tabFor,textOf,el,span,toast} from './core.js'
import {panel} from './dialogs.js'
import {replaceScene} from './editor.js'
import {differences} from './live-transform.js'

const labels={pos:tr('位置','Position'),rot:tr('旋转','Rotation'),size:tr('缩放','Scale')}
const defaults={pos:[0,0,0],rot:[0,0,0],size:[1,1,1]}

/** A generation handle from a recycled slot cannot match the original TML index. */
export function target(world,row){
    const path=world.path.replace(/^(\.\/)+/,'')
    if(row.id>0&&row.id<world.authored&&path.startsWith('assets/')&&file(path)?.kind==='scene')
        return path
}

function sameSource(tab,path,stamp,text){
    if(tabFor(path)!==tab||tab.stamp!==stamp||!tab.editable||tab.conflict||tab.fields?.size||
        textOf(tab)!==text||file(path)?.stamp!==stamp)
        throw Error(tr('关卡已更改或有未应用的属性，请检查草稿并重新试玩','Level changed or has pending properties. Review the draft and restart.'))
}

function original(nodes,row){
    const node=nodes[row.id]
    if(node?.name!==row.name||node.parent!==row.owner)
        throw Error(tr('实体名称或父级与主关卡不一致','Entity or parent name differs from the main level'))
    return node.values
}

/** Apply one isolated history event. Only changed TML fields appear in the confirmation. */
export async function keep(world,row,stamps){
    const path=target(world,row),stamp=stamps.get(path)
    if(!path||stamp===undefined)throw Error(tr('无法确定实体所属的主关卡','Could not identify the main level for this entity'))
    const tab=await act.open(path,undefined,false)
    const text=textOf(tab),revision=tab.revision
    sameSource(tab,path,stamp,text)
    const outline=text=>api('scene',{path,text,outline:true})
    const source=original((await outline(text)).nodes,row)
    if(text!==tab.saved){
        const saved=original((await outline(tab.saved)).nodes,row)
        for(const key of ['type','mesh','pos','rot','size'])
            if(JSON.stringify(source[key])!==JSON.stringify(saved[key]))
                throw Error(tr('此实体的草稿与启动时不同，请核对后重启试玩','The draft changed since launch. Review and restart playback.'))
    }
    const fields=differences(row.local,source)
    if(!Object.keys(fields).length)return toast(tr('局部变换与关卡一致','Local transform matches the level'))
    const changes=[{op:'set',entity:row.name,fields}]
    const draft=await api('scene',{path,text,outline:true,changes})
    const result=original(draft.nodes,row)
    if(Object.keys(differences(row.local,result)).length)throw Error(tr('变换无法准确写入关卡','Cannot write an accurate transform to this level'))
    const body=el('div','stack live-review')
    body.append(span(path+' · '+row.name,'bright'),span(tr('第 '+world.tick+' 刻的局部变换','Local transform at tick '+world.tick),'muted'))
    for(const [key,values] of Object.entries(fields)){
        const box=el('div','stack')
        box.append(span(labels[key],'sub'),span((source[key]??defaults[key]).join('  '),'muted'),
            span('→  '+values.join('  '),'bright'))
        body.append(box)
    }
    body.append(span(tr('显隐只在试玩中生效。关卡编辑支持撤销。','Visibility only applies during playback. You can undo level edits.')+
        (S.settings.autosave?tr('已开启自动保存。','Autosave is on.'):tr('确认后可以在保存前检查草稿。','You can review the draft before saving.')),'small muted'))
    const label=S.settings.autosave?tr('更新关卡并自动保存','Update level and autosave'):tr('写入关卡草稿','Write to level draft')
    if(await panel(tr('保留试玩变换','Keep play transform'),body,[['',tr('取消','Cancel')],['keep',label,'primary']])!=='keep')return
    const disk=await api(query('document',path))
    sameSource(tab,path,stamp,text)
    if(S.liveWorld!==world||disk.stamp!==stamp||disk.revision!==revision||disk.text!==tab.saved)
        throw Error(tr('已切换快照或磁盘文件已更新，请重新试玩','Snapshot or disk file changed. Restart playback.'))
    replaceScene(tab,draft.text,row.name)
    await act.open(path,'visual')
    toast(tr('已保留 ','Kept ')+row.name+tr(' 的局部变换 · Ctrl Z 撤销',' local transform · Ctrl Z to undo'))
}
