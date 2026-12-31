import {tr} from './project-language.js'
import {position,actions} from './hud-data.js'

const paths={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}

/** Mirror runtime button eligibility and stable order in logical HUD coordinates. */
export function stops(data,screen){
    const items=[]
    for(const [index,w] of data.widgets.entries()){
        if(w.type!=='button'||w.hidden||w.opacity===0||w.tab<0)continue
        const {x,y}=position(w,screen)
        if(x>=screen[0]||x+w.w<=0||y>=screen[1]||y+w.h<=0)continue
        const rank=64*((w.tab||65)-1)+index
        items.push({w,rank,x:x+w.w/2,y:y+w.h/2})
    }
    return items.sort((a,b)=>a.rank-b.rank)
}

export function step(items,id,key){
    const i=items.findIndex(s=>s.w.id===id)
    if(i<0)return key==='Shift Tab'?items.at(-1):items[0]
    if(key==='Tab'||key==='Shift Tab')return items[(i+(key==='Tab'?1:-1)+items.length)%items.length]
    const current=items[i]
    if(!Object.hasOwn(paths,key))return current
    const [x,y]=paths[key]
    let score=Infinity,best=current
    for(const item of items){
        const dx=item.x-current.x,dy=item.y-current.y
        const ahead=x*dx+y*dy
        if(ahead<=0)continue
        const cost=ahead**2+4*(x*dy-y*dx)**2
        if(cost<score){score=cost;best=item}
    }
    return best
}

/** Focus rehearsal never sends game commands or edits the document. */
export function rehearse(v,board,nodes){
    let id='',result=''
    function selected(key){
        return step(stops(v.data,v.screen),id,key)?.w
    }
    function show(w,confirm=false){
        nodes.get(id)?.classList.remove('hud-focused')
        id=w?.id||''
        result=confirm&&w?tr('已模拟 ','Simulated ')+actions[w.action||'jump']:''
        const node=nodes.get(id)
        node?.classList.add('hud-focused')
        if(node)node.scrollIntoView({block:'nearest',inline:'nearest'})
        board.dataset.hudFocus=id
        board.dataset.hudAction=confirm&&w?w.action||'jump':''
    }
    function begin(){
        board.tabIndex=-1
        board.focus({preventScroll:true})
        show(selected('Tab'))
    }
    function click(e){
        const key=e.target.closest('.hud-widget')?.dataset.widget
        const w=v.data.widgets.find(w=>w.id===key&&w.type==='button'&&w.opacity!==0&&!w.hidden)
        if(!w)return
        e.preventDefault()
        board.focus({preventScroll:true})
        show(w,true)
        v.status()
    }
    function key(name){
        if(name==='Escape'){v.endPreview();return true}
        if(name==='Delete'||name==='Ctrl D')return true
        if(document.activeElement!==board)return false
        if(!Object.hasOwn(paths,name)&&!['Tab','Shift Tab','Enter','Space'].includes(name))return false
        const w=selected(name)
        if(!w&&name.endsWith('Tab'))return false
        show(w,name==='Enter'||name==='Space')
        v.status()
        return true
    }
    function hint(){
        const note=result||tr('Tab / 方向键选择 · Enter 确认 · Esc 退出','Tab or arrows to select · Enter to confirm · Esc to exit')
        return id?id+'   ·   '+note:tr('预览成品 · Esc 退出','UI preview · Esc to exit')
    }
    return {begin,click,key,hint,refresh:()=>show(selected('')),clear:()=>show(null)}
}
