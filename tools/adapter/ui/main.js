import {translate} from './messages.js'

const $=id=>document.getElementById(id)
const fields=['sdk','folder','project']
const language=$('language')
let machine={platform:'windows'},state={},busy=false
const tr=key=>translate(language.value,key)

/** Send only the fields needed by this action to the current loopback session. */
async function request(name,value={}){
    const response=await fetch('./api/'+name,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),
    })
    if(!response.ok)throw Error('Local builder is unavailable')
    return response.json()
}

/** Preserve input and the last diagnostic when switching languages. */
function render(){
    const zh=language.value==='zh'
    document.documentElement.lang=zh?'zh-CN':'en'
    for(const node of document.querySelectorAll('[data-text]'))node.textContent=tr(node.dataset.text)
    for(const node of document.querySelectorAll('[data-title]')){
        node.title=tr(node.dataset.title)
        node.setAttribute('aria-label',node.title)
    }
    for(const node of document.querySelectorAll('[data-placeholder]'))node.placeholder=tr(node.dataset.placeholder)
    const {code,detail}=state
    const done=code==='done',stopped=code==='stopped'||code==='offline'
    const error=code&&!['working','choosing','done','stopped'].includes(code)
    $('builder').hidden=done||stopped
    $('success').hidden=!done
    $('again').hidden=!done
    $('generate').hidden=done||stopped
    $('generate').disabled=busy||!machine.compiler
    $('close').disabled=busy
    $('generate').querySelector('span').textContent=tr(code==='working'?'working':'build')
    $('compiler').textContent=machine.compiler||tr('absent')
    $('compiler').classList.toggle('warn',!machine.compiler)
    $('message').hidden=!code||code==='choosing'
    $('message').classList.toggle('warn',!!error)
    $('message').classList.toggle('ok',done)
    $('message').classList.toggle('busy',busy)
    const name=code==='compiler'?machine.platform:code==='module'?'badModule':code
    $('status').textContent=name?tr(name):''
    $('detail').textContent=detail||''
    $('detail').hidden=!detail
    const focus=code==='missing'?'sdk':code==='exists'?'folder':code
    for(const id of fields){
        $(id).disabled=busy
        $(id).setAttribute('aria-invalid',String(focus===id))
    }
    for(const pick of document.querySelectorAll('.pick')){
        pick.disabled=busy
        pick.setAttribute('aria-label',tr('browse')+' · '+$(pick.dataset.target).labels[0].textContent)
    }
    if(done){
        $('module').value=state.module
        $('digest').textContent=state.sha256
    }
    if(state.code==='working')$('builder').setAttribute('aria-busy','true')
    else $('builder').removeAttribute('aria-busy')
}

/** Serialize native dialogs and compilation. A cancelled dialog keeps the existing path. */
async function perform(name,target){
    if(busy)return
    const before=state
    busy=true
    state={code:name==='build'?'working':'choosing'}
    render()
    try{
        const data=name==='build'?Object.fromEntries(fields.map(k=>[k,$(k).value.trim()])):{language:language.value}
        const next=await request(name,data)
        if(next.code==='picked'){
            $(target).value=next.detail
            state=machine.compiler?{}:{code:'compiler'}
        }else if(next.code==='cancelled')state=before
        else state=next
    }catch{
        state={code:'offline'}
    }finally{
        busy=false
        render()
    }
    if(state.code==='done'){
        $('project').value=''
        $('module').focus()
        $('module').select()
    }else if(state.code==='stopped'){
        $('project').value=''
        window.close()
    }else if(name==='build'){
        const key=state.code==='missing'?'sdk':state.code==='exists'?'folder':state.code
        if(fields.includes(key))$(key).focus()
    }
}

language.onchange=render
$('close').onclick=()=>perform('stop')
$('again').onclick=()=>{
    state={}
    render()
    $('project').focus()
}
$('module').onclick=()=>{ $('module').select() }
$('builder').onsubmit=event=>{
    event.preventDefault()
    if(machine.compiler)perform('build')
}
for(const pick of document.querySelectorAll('.pick')){
    pick.onclick=()=>perform('directory',pick.dataset.target)
}
for(const id of fields){
    $(id).oninput=()=>{
        if(state.code&&machine.compiler){
            state={}
            render()
        }
    }
}
try{
    machine=await request('init')
    language.value=machine.language
    $('version').textContent=machine.version
    $('system').textContent=(machine.platform==='windows'?'Windows':'Linux')+' x64'
    $('sdk').value=machine.sdk
    $('folder').value=machine.folder
    $('file').textContent=machine.filename
    if(!machine.compiler)state={code:'compiler'}
}catch{
    state={code:'offline'}
}
render()
