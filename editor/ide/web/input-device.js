import {el,btn,span} from './core.js'
import {caption,mark,gamepad,mapped,names,override} from './controls-data.js'

function cap(view,source){
    const value=mapped(view.data,source)
    const node=btn(null,caption(source)+' · '+names[value],()=>view.pick(source),mark(source),'imap-key')
    node.dataset.control=source
    node.classList.toggle('bound',value!=='none')
    node.classList.toggle('edited',override(view.data,source)!==undefined)
    node.setAttribute('aria-pressed',view.selected===source)
    return node
}
function board(view){
    const root=el('div','imap-keyboard stack')
    for(const letters of ['1234567890','QWERTYUIOP','ASDFGHJKL','ZXCVBNM']){
        const row=el('div','row')
        for(const s of letters)row.append(cap(view,s))
        root.append(row)
    }
    const foot=el('div','row')
    foot.append(...['Shift','Space','MouseRight'].map(k=>cap(view,k)))
    root.append(foot)
    return root
}
function controller(view){
    const box=el('div','imap-pad')
    /** Fixed original vector drawing. All project labels use textContent. */
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 600 280')
    svg.setAttribute('aria-hidden','true')
    svg.innerHTML=`<defs>
        <linearGradient id="imapBody" x2="0" y2="1">
            <stop stop-color="#515661"/><stop offset=".6" stop-color="#343740"/><stop offset="1" stop-color="#23262e"/>
        </linearGradient>
        <radialGradient id="imapGrip">
            <stop stop-color="#30323a"/><stop offset=".78" stop-color="#292b31"/><stop offset="1" stop-color="#454952"/>
        </radialGradient>
    </defs>
    <path d="M152 49Q114 46 93 81Q49 147 53 237Q58 274 93 262Q110 256 154 198Q164 185 195 185
        Q215 215 261 190H339Q385 215 405 185Q436 185 446 198Q490 256 507 262Q542 274 547 237
        Q551 147 507 81Q486 46 448 49Z" fill="url(#imapBody)" stroke="#686b77" stroke-width="1.4"/>
    <path d="M218 57H382L372 119Q372 124 364 124H236Q228 124 228 119Z" stroke="#585b66" fill="#24262e"/>
    <path d="M278 128H322" stroke="#ee9277" stroke-width="3" stroke-linecap="round"/>
    <g fill="#17181e" stroke="#525560" stroke-width="2">
        <path d="M133 72H157V95H180V119H157V142H133V119H110V95H133Z"/>
        <circle cx="228" cy="164" r="33"/><circle cx="372" cy="164" r="33"/>
        <circle cx="300" cy="157" r="11"/><rect x="193" y="67" width="9" height="21" rx="4"/>
        <rect x="398" y="67" width="9" height="21" rx="4"/>
    </g>
    <g fill="url(#imapGrip)" stroke="#646873"><circle cx="228" cy="164" r="23"/><circle cx="372" cy="164" r="23"/></g>`
    box.append(svg)
    for(const [i,[x,y]] of [[455,147],[494,108],[416,108],[455,69],[168,29],[432,29],[97,29],[503,29]].entries()){
        const node=cap(view,gamepad[i])
        node.style.left=x/6+'%';node.style.top=y/2.8+'%'
        node.classList.toggle('shoulder',i>=4)
        box.append(node)
    }
    return box
}
function phone(view){
    const screen=el('div','imap-phone')
    if(view.photo){
        const image=el('img')
        image.alt='';image.src=view.photo;image.draggable=false
        screen.append(image)
    }
    const left=el('div','row'),right=el('div','row')
    screen.append(left,right)
    for(const [i,[side,action,label,title]] of view.rows.entries()){
        const node=btn(null,title,()=>view.pick(i),label,'imap-touch')
        node.dataset.touch=String(i)
        node.classList.toggle('main',side==='primary')
        node.setAttribute('aria-pressed',i===view.selected)
        ;(side==='left'?left:right).append(node)
    }
    return screen
}
function hints(view){
    const row=el('div','row imap-hints')
    for(const [i,[keys,title]] of view.rows.entries()){
        const node=btn(null,title,()=>view.pick(i),'','row')
        for(const key of keys.trim().split(/\s+/))node.append(el('kbd','',key))
        node.append(span(title,'truncate'))
        node.dataset.item=i
        node.setAttribute('aria-pressed',i===view.selected)
        row.append(node)
    }
    return row
}
export function device(view){
    const draw={pad:controller,keys:board,touch:phone,hints}
    return draw[view.mode](view)
}
