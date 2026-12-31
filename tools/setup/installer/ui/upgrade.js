import {$,t,size} from './text.js'

/** Show the exact transaction the user is approving, including the destination and retained files. */
export function review(next){
    const info=next.upgrade
    const table=$('upgrade')
    table.hidden=next.phase!=='upgradeReady'
    table.replaceChildren()
    if(table.hidden)return
    const row=(label,value,kind='')=>{
        const term=document.createElement('dt'),amount=document.createElement('dd')
        term.textContent=t(label)
        amount.textContent=value
        if(kind)amount.className=kind
        table.append(term,amount)
    }
    row('sourceRelease',info.version+'   /   '+info.from)
    row('targetRelease',$('version').textContent+'   /   '+info.to,'new-build')
    row('keepCount',t('itemsCount',info.kept))
    row('writeCount',t('itemsCount',info.added+info.replaced)+'   ·   '+size(info.bytes))
    row('recoverCount',t('itemsCount',info.retired+info.replaced)+'   ·   '+size(info.recovery))
    return t('upgradeHint')+'\n'+next.path
}
