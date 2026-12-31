import {tr,el,span,input,btn,guard,base,phone} from './core.js'
import {insert,picked,scale} from './timeline-keys.js'
import {materialOptions} from './timeline-properties.js'
import {fields,startOf,round,handles} from './timeline-format.js'
import {sounds,clips} from './timeline-files.js'

export function choice(entries,value){
    const field=el('select')
    for(const item of entries){
        const [val,label]=Array.isArray(item)?item:[item,item]
        field.add(new Option(label,val))
    }
    field.value=value
    return field
}
export function row(box,label,field,name){
    const line=el('label','field cut-field')
    if(name)field.name='film-'+name
    if(!field.hasAttribute('aria-label'))field.setAttribute('aria-label',label)
    line.append(span(label),field)
    box.append(line)
    return field
}
export function number(value,min=0,max=86400){
    const result=input('',String(value),'number')
    Object.assign(result,{required:true,min,max,step:'any'})
    result.removeAttribute('aria-label')
    return result
}
const checked=v=>Object.assign(el('input'),{type:'checkbox',checked:v})
function control(view,form,spec,at,value){
    const [label,type,lo=-1e8,hi=1e8]=spec
    let field,read
    if(type==='vec'){
        field=el('div','cut-vector row')
        const rgb=view.lanes.some(l=>l.id===view.tab.cutPick?.id&&l.kind==='properties')
        for(let i=0;i<3;i++){
            const part=number(value[i],lo,hi)
            part.title=label+' '+(rgb?'RGB':'XYZ')[i]
            part.setAttribute('aria-label',part.title)
            part.name='film-'+at+'-'+i
            field.append(part)
        }
        read=()=>[...field.children].map(e=>+e.value)
    }else if(type==='bool'){
        field=checked(value);read=()=>field.checked
    }else if(type==='time'||type==='number'){
        field=type==='time'?number(value,0,view.data.duration):number(value,lo,hi)
        read=()=>+field.value
    }else if(type==='material')field=choice(materialOptions(view.nodes,value),value)
    else if(Array.isArray(type))field=choice(type,value)
    else {
        const list=type==='animation'?clips(view):type==='node'?view.nodes?.map(n=>n.name):type==='sound'?sounds(view):null
        if(list?.length){
            if(!list.includes(value))list.unshift(value)
            field=choice(list,value)
        }else{
            field=input(label,value)
            field.required=true
        }
    }
    row(form,label,field,at+'')
    return read||(()=>field.value)
}
function easing(form,key,values){
    const mode=form.elements.namedItem('film-2')
    const points=key[3]||handles,box=el('div','cut-handles')
    const inputs=points.map((v,i)=>row(box,['X1','Y1','X2','Y2'][i],number(v,0,1),'handle-'+i))
    function update(){
        box.hidden=mode.value!=='bezier'
        for(const part of inputs)part.disabled=box.hidden
    }
    mode.addEventListener('change',update)
    update()
    form.append(box)
    return ()=>mode.value==='bezier'?[...values.map(f=>f()),inputs.map(i=>+i.value)]:values.map(f=>f())
}
function submit(form,title,name,fn){
    const ok=btn('Check',title,null,title,'primary',14)
    ok.type='submit';ok.id=name;ok.disabled=true
    form.oninput=()=>{ok.disabled=false}
    form.onchange=form.oninput
    form.onsubmit=e=>{e.preventDefault();if(!ok.disabled)guard(fn)()}
    form.append(ok)
}
function setting(view,form){
    const g=view.data
    const duration=row(form,tr('总秒数','Duration (s)'),number(g.duration,.000001),'duration')
    const bars=row(form,tr('宽银幕','Widescreen'),checked(g.bars!==false),'bars')
    const fade=row(form,tr('淡入淡出','Fade'),number(g.fade||0,0),'fade')
    form.append(span(tr('调整总时长会等比缩放关键帧和过渡。音频保持原速。','Changing duration scales keyframes and transitions. Audio keeps its original speed.'),'small muted'))
    submit(form,tr('更新影片','Update movie'),'cut-update',()=>view.apply(doc=>{
        doc.bars=bars.checked
        doc.fade=+fade.value
        scale(doc,+duration.value)
        return null
    }))
}
export function timelineFields(root,view,group,heading){
    const {data,tab}=view
    const pick=tab.cutPick,lane=picked(view.lanes,pick),i=pick?.index
    const key=lane?.rows[i]
    heading(root,'Film',base(tab.path),tr('过场动画  ·  ','Cinematic  ·  ')+data.duration+tr(' 秒  ·  ',' s  ·  ')+view.fps+' fps')
    if(key){
        const host=group(root,lane.icon,lane.title,(i+1)+' / '+lane.rows.length)
        const form=el('form','cut-form stack')
        if(lane.kind==='clips'){
            form.append(span(tr('开始于 ','Starts at ')+round(startOf(lane,i))+tr(' 秒。修改长度会调整相邻片段。',' s. Changing length adjusts adjacent clips.'),'muted small'))
        }
        const values=fields(lane).map((spec,n)=>control(view,form,spec,n,key[n]??0))
        if(lane.kind==='camera')form.append(span(tr('拖动画面环绕，Shift 拖动平移，滚轮推拉。点击顶部的「记录机位」写入。','Drag to orbit, Shift-drag to pan and scroll to zoom. Click Record camera to save the view.'),'muted small'))
        const read=['look','mix','properties'].includes(lane.kind)?easing(form,key,values):()=>values.map(f=>f())
        submit(form,tr('应用关键帧','Apply keyframe'),'cut-apply',()=>view.apply((g,l,k)=>insert(g,l,read(),k)))
        const strip=el('div','row wrapping')
        const clip=lane.kind==='clips'
        strip.append(btn('Plus',tr('向这条轨道添加关键帧','Add a keyframe to this track'),()=>view.add(lane),clip?tr('拆分','Split'):tr('添加','Add'),'solid',14),
            btn('Trash2',tr('删除关键帧','Delete keyframe'),()=>view.remove(false),tr('删除','Delete'),'solid danger',14))
        if(lane.rows.length>1)strip.append(btn('Trash',tr('删除整条轨道','Delete track'),()=>view.remove(true),'','tiny',14))
        host.append(form,strip)
    }
    const settings=group(root,'SlidersHorizontal',tr('影片设置','Movie settings'),view.lanes.length+tr(' 轨',' tracks'))
    const form=el('form','cut-form stack')
    settings.append(form);setting(view,form)
    const language=choice([['zh',tr('中文','Chinese')],['en','English']],tab.cutLang||'zh')
    row(settings,tr('字幕预览','Caption preview'),language,'lang')
    language.onchange=()=>{tab.cutLang=language.value;view.updateCaptions()}
    if(phone())settings.append(btn('Film',tr('影片导出','Movie export'),view.export,tr('影片导出','Movie export'),'solid',14))
}
