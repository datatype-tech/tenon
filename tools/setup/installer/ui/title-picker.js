import {lang,size,t} from './text.js'

const tr=(zh,en)=>lang()==='zh'?zh:en
const key=game=>'game:'+game.project
let catalog=[]
export function setCatalog(games){catalog=games||[]}

export function installedGames(groups){
    if(!groups?.games)return []
    const titles=catalog.filter(game=>groups[key(game)])
    return titles.length?titles:catalog
}

function node(tag,cls,text){
    const item=document.createElement(tag)
    if(cls)item.className=cls
    if(text)item.textContent=text
    return item
}

/** Draft a whole selection. Escape and Cancel never touch the parent form. */
function pick(operation,machine,games,chosen,amount,commit){
    const dialog=node('dialog','titles-modal')
    dialog.setAttribute('aria-labelledby','titles-heading')
    const header=node('div','titles-header'),heading=node('h2')
    heading.id='titles-heading'
    heading.textContent=operation==='remove'?tr('选择要移除的游戏','Choose games to remove'):
        operation==='add'?tr('选择要加装的游戏','Choose games to add'):tr('选择示例游戏','Choose sample games')
    const all=node('button','titles-all',tr('全选','All')),none=node('button','titles-none',tr('清空','Clear'))
    all.type=none.type='button'
    header.append(heading,all,none)
    const list=node('div','titles-list')
    const rows=games.map(game=>{
        const item=node('label','title-choice'),input=node('input')
        input.type='checkbox'
        input.value=game.project
        input.checked=chosen.includes(game)
        const title=tr(game.title,game.name),text=node('div')
        input.setAttribute('aria-label',title)
        text.append(node('strong','',title),node('small','',tr(game.genre,game.category)))
        item.append(input,text,node('span','',size(machine.titles[game.project])))
        list.append(item)
        return input
    })
    const foot=node('div','titles-bottom')
    const summary=node('div','titles-total'),count=node('strong'),bytes=node('span')
    summary.setAttribute('role','status')
    const cancel=node('button','titles-cancel',tr('取消','Cancel'))
    const save=node('button','primary titles-apply',tr('确定','Apply'))
    cancel.type=save.type='button'
    const costs=node('div','titles-costs'),shared=node('small','titles-shared')
    costs.append(bytes,shared)
    summary.append(count,costs)
    foot.append(summary,cancel,save)
    const current=()=>games.filter((_,i)=>rows[i].checked)
    function update(){
        const picked=current()
        count.textContent=picked.length+' / '+games.length+tr(' 款',' selected')
        const total=amount(picked),common=total-picked.reduce((n,g)=>n+machine.titles[g.project],0)
        bytes.textContent=size(total)
        shared.hidden=common<=0
        shared.textContent=common>0?tr('含共用工具 ','Shared tools · ')+size(common).replace(' ','\u00a0'):''
        all.disabled=picked.length===games.length
        none.disabled=!picked.length
    }
    list.onchange=update
    all.onclick=none.onclick=event=>{
        for(const row of rows)row.checked=event.currentTarget===all
        update()
    }
    cancel.onclick=()=>dialog.close()
    save.onclick=()=>{
        const result=current()
        dialog.close()
        commit(result)
    }
    dialog.onclose=()=>dialog.remove()
    dialog.append(header,list,foot)
    document.body.append(dialog)
    update()
    dialog.showModal()
    rows[0]?.focus({preventScroll:true})
}

/** The shared launcher and analysis tools count once, on first install or last removal. */
export function titlePicker(machine,input,operation,existing={},initial=''){
    if(!input||!catalog.length||catalog.some(game=>!machine.titles?.[game.project]))return null
    const installed=installedGames(existing),remove=operation==='remove',install=operation==='install'
    const available=install?catalog:remove?installed:catalog.filter(g=>!installed.includes(g))
    if(!available.length)return null
    const ids=initial.split(',')
    let chosen=initial?available.filter(g=>ids.includes(g.project)):available
    const sum=items=>items.reduce((n,g)=>n+machine.titles[g.project],0)
    const common=machine.sizes.games-sum(catalog)
    function amount(items){
        if(!items.length)return 0
        const shared=remove?items.length===installed.length:!existing.games
        return sum(items)+(shared?common:0)
    }
    const row=input.closest('label'),box=node('div','game-selection'),button=node('button','choose-titles')
    row.replaceWith(box)
    box.append(row,button)
    button.id=operation+'-titles'
    button.type='button'
    button.setAttribute('aria-haspopup','dialog')
    if(!install){
        input.disabled=false
        input.checked=false
    }
    button.onclick=()=>{
        pick(operation,machine,available,input.checked?chosen:[],amount,result=>{
            input.checked=!!result.length
            chosen=input.checked?result:available
            input.dispatchEvent(new Event('change',{bubbles:true}))
        })
    }
    function display(locked){
        const selection=locked?installedGames(locked):input.checked?chosen:[]
        const total=selection.length
        const base=locked?sum(selection)+(total?common:0):amount(total?selection:available)
        const text=tr('选择','Choose')+' '+total+' / '+available.length
        button.textContent=locked?total+' / '+catalog.length:text
        button.disabled=!!locked
        button.setAttribute('aria-label',tr('选择示例游戏','Choose sample games')+' · '+total+' / '+available.length)
        row.querySelector('.size').textContent=size(base)
        const note=row.querySelector('small')
        if(total&&total<catalog.length){
            const name=tr(selection[0].title,selection[0].name)
            note.textContent=total===1?name:tr(name+' 等 '+total+' 款',name+' + '+(total-1))
        }else if(!install&&available.length<catalog.length){
            note.textContent=tr('可选 '+available.length+' 款',available.length+' available')
        }else if(!locked)note.textContent=t('gamesDesc')
    }
    return {display,amount:()=>amount(chosen),
        titles:()=>chosen.length===catalog.length?'':chosen.map(g=>g.project).join(','),
        groups:()=>!input.checked?[]:remove&&chosen.length===installed.length||chosen.length===catalog.length?
            ['games']:chosen.map(key)}
}
