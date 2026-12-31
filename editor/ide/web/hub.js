import {hydrate,icon} from './icons.js'
import {projectImport} from './hub-import.js'
import {cards,labels} from './hub-text.js'

const ui=id=>document.getElementById(id)
const text=key=>labels[key][lang==='zh'?0:1]
const nameOf=key=>cards[key][lang==='zh'?1:2]
const configured=new URLSearchParams(location.search).get('lang')
let template='meridian',category='all',lang,model,pulse,busy=false,notice

function issue(message=''){
    ui('error').hidden=!message
    ui('error').textContent=message
}
function library(open){
    ui('library').classList.toggle('open',open)
    ui('recent').setAttribute('aria-expanded',open)
    if(open)ui('search').focus()
    else ui('recent').focus()
}
async function request(path,data){
    const options=data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}
    const res=await fetch(path,options)
    const result=await res.json()
    if(!res.ok)throw Error(result.error||res.statusText)
    return result
}

async function open(name,create=false){
    if(busy)return
    issue()
    if(create){
        if(!name||/[\\/:*?"<>|\u0000-\u001f]/.test(name)||name.startsWith('.')||name.endsWith('.'))return issue(text('invalid'))
        if(model.items.some(item=>item.name===name))return issue(text('duplicate'))
    }
    busy=true
    for(const el of document.querySelectorAll('button,select,input'))el.disabled=true
    ui('new').firstElementChild.textContent=text(create?'creating':'opening')
    try{
        const {url}=await request(create?'create':'open',{name,template,language:lang})
        location.assign(url)
    }catch(e){
        busy=false
        issue(e instanceof TypeError?text('retry'):e.message)
        for(const el of document.querySelectorAll('button,select,input'))el.disabled=false
        ui('new').firstElementChild.textContent=text('start')
    }
}

function element(tag,content,style=''){
    const el=document.createElement(tag)
    el.textContent=content
    el.className=style
    return el
}
function projects(){
    const list=ui('projects')
    const query=ui('search').value.trim().toLowerCase()
    const date=new Intl.DateTimeFormat(lang==='en'?'en-GB':'zh-CN',{dateStyle:'medium'})
    const items=model.items.filter(x=>x.name.toLowerCase().includes(query))
    list.replaceChildren()
    ui('count').textContent=items.length
    if(!items.length){
        const blank=element('div','','empty')
        blank.append(icon('Folders',28),element('strong',text(query?'none':'empty')))
        if(!query)blank.append(element('span',text('intro')))
        list.append(blank)
    }
    for(const item of items){
        const row=element('button','')
        const label=element('span','')
        label.append(element('strong',item.name),element('small',date.format(item.time)))
        row.title=item.name
        row.append(icon('Folder',20),label,icon('ChevronRight',14))
        row.onclick=()=>open(item.name)
        list.append(row)
    }
}
function choose(key){
    template=key
    ui('selected').textContent=nameOf(key)
    for(const el of ui('templates').children)el.setAttribute('aria-pressed',el.dataset.key===key)
    issue()
}

function gallery(){
    const nav=ui('categories'),grid=ui('templates')
    nav.replaceChildren()
    for(const id of ['all','game','scene','system']){
        const b=element('button',text(id))
        b.type='button'
        b.setAttribute('aria-pressed',category===id)
        b.onclick=()=>{category=id;gallery();nav.querySelector('[aria-pressed=true]').focus()}
        nav.append(b)
    }
    grid.replaceChildren()
    const keys=Object.keys(cards).filter(k=>model.templates.includes(k)&&(category==='all'||cards[k][0]===category))
    for(const key of keys){
        const b=element('button','','cover')
        b.type='button'
        b.dataset.key=key
        const image=document.createElement('img')
        image.alt=''
        image.src='preview/'+key
        const mark=element('span','','check')
        mark.append(icon('Check',14))
        const label=element('span','','caption')
        label.append(element('strong',nameOf(key)),element('small',cards[key][lang==='zh'?3:4]))
        b.append(image,mark,label)
        b.onclick=()=>choose(key)
        grid.append(b)
    }
    choose(keys.includes(template)?template:keys[0])
}

function paint(){
    document.documentElement.lang=lang==='zh'?'zh-CN':'en'
    document.title=text('title')+' · Tenon'
    ui('language').value=lang
    for(const item of document.querySelectorAll('[data-text]'))item.textContent=text(item.dataset.text)
    for(const item of document.querySelectorAll('[data-tip]')){
        item.title=text(item.dataset.tip)
        item.setAttribute('aria-label',item.title)
    }
    ui('search').placeholder=text('search')
    ui('search').setAttribute('aria-label',text('search'))
    ui('version').textContent=model.version
    ui('root').textContent=model.display
    ui('root').title=model.path
    ui('notice').textContent=''
    hydrate()
    projects()
    gallery()
}

async function reload(){
    try{
        model=await request('projects')
        lang||=['zh','en'].includes(configured)?configured:model.language
        if(model.desktop&&!pulse)pulse=setInterval(()=>request('heartbeat').catch(()=>issue(text('retry'))),45000)
        paint()
    }catch(e){issue(e instanceof TypeError&&lang?text('retry'):e.message)}
}

projectImport({ui,text,issue,open,reload,context:()=>!busy&&model&&{model,lang}})
ui('refresh').onclick=reload
ui('search').oninput=()=>{if(model)projects()}
ui('recent').onclick=()=>library(!ui('library').classList.contains('open'))
ui('hide').onclick=()=>library(false)
ui('language').onchange=e=>{lang=e.target.value;if(model)paint()}
ui('name').oninput=()=>issue()
ui('copy').onclick=async()=>{
    if(!model)return
    try{
        await navigator.clipboard.writeText(model.path)
        ui('notice').textContent=text('copied')
        clearTimeout(notice)
        notice=setTimeout(()=>ui('notice').textContent='',2000)
    }catch{
        ui('root').textContent=model.path
        window.getSelection().selectAllChildren(ui('root'))
    }
}
ui('create').onsubmit=e=>{e.preventDefault();if(model)open(ui('name').value.trim(),true)}
addEventListener('keydown',e=>{
    if(e.key==='Escape'){
        if(ui('library').classList.contains('open'))library(false)
        issue()
    }
})
addEventListener('pageshow',e=>{
    if(!e.persisted)return
    busy=false
    for(const item of document.querySelectorAll('button,select,input'))item.disabled=false
    reload()
})
reload()
