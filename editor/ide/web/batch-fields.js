import {state as S,el,span,btn,act} from './core.js'
import {defaults} from './fields.js'
import {changeField} from './changes.js'
import {selected} from './selection.js'

const ops=['pos','rot','size']
const round=n=>+n.toFixed(9)
const component=(v,i)=>Array.isArray(v)?v[i]:v
export function shared(){
    const t=S.tab,model=S.scene.model
    const rows=selected().map(name=>{
        const obj=S.scene.byName.get(name)
        const base=defaults(obj,model.camera,true)
        if(obj.properties?.material)base.material=obj.properties.material
        const initial={...base,...t.fields?.get(name)}
        return {name,base,initial,values:{...initial},id:obj.handle}
    })
    const lead=rows.at(-1)
    function change(_name,key,_original,value,index){
        for(const r of rows){
            let next=value
            if(Array.isArray(value)){
                if(ops.includes(key))next=value.map((v,i)=>{
                    const original=lead.initial[key][i],start=r.initial[key][i]
                    if(v===original)return start
                    return round(key==='size'&&original?start*v/original:start+v-original)
                })
                else if(index!==undefined){
                    next=r.values[key].slice()
                    next[index]=value[index]
                }
            }
            r.values[key]=next
            changeField(t,r.name,key,r.base[key],next)
        }
    }
    function keep(field,key){
        if(!rows.every(r=>Object.hasOwn(r.base,key)))return false
        const select=field.querySelector('select')
        if(select){
            const min=Math.min(...rows.map(r=>r.id))
            for(const option of key==='material'?[...select.options]:[]){
                if(S.scene.byName.get(option.value).handle>min)option.remove()
            }
            if(!select.options.length)return false
            if(rows.some(r=>r.initial[key]!==lead.initial[key])){
                select.add(new Option(key==='material'?'多种材质':'多种形状','',true,true),0)
                select.options[0].disabled=true
            }
            field.querySelector('button')?.remove()
        }else if(!ops.includes(key)){
            for(const [i,input] of [...field.querySelectorAll('input[type=number]')].entries()){
                if(rows.some(r=>component(r.initial[key],i)!==component(lead.initial[key],i))){
                    input.value='';input.placeholder='—';input.title+=' · 值不同'
                }
            }
        }
        return true
    }
    function arrange(root,group){
        if(!rows.every(r=>r.base.pos)||new Set(rows.map(r=>S.scene.entries.get(r.name).parent)).size!==1)return
        const panel=group(root,'AlignLeft','排列','局部原点')
        for(const [op,label] of [['align','对齐'],['space','均分']]){
            if(op==='space'&&rows.length<3)continue
            const row=el('div','row batch-place')
            row.append(span(label))
            for(const [i,k] of ['X','Y','Z'].entries()){
                const action=()=>arrangeAxis(rows,op,i)
                const button=btn(null,(op==='align'?'对齐到 '+lead.name:'保持两端均匀分布')+' · '+k,action,k,'solid fill')
                button.dataset.place=op+k
                row.append(button)
            }
            panel.append(row)
        }
    }
    return {change,keep,arrange}
}

async function arrangeAxis(rows,op,index){
    const t=S.tab
    const pos=r=>t.fields?.get(r.name)?.pos||r.base.pos
    if(!rows.every(r=>pos(r).every(Number.isFinite)))throw Error('请先补全位置数值')
    const sorted=rows.slice().sort((a,b)=>pos(a)[index]-pos(b)[index])
    const start=pos(sorted[0])[index],end=pos(sorted.at(-1))[index]
    const target=pos(rows.at(-1))[index]
    if(op==='space'&&start===end)throw Error('所选实体在该轴重合，请先调整两端位置')
    for(const [i,r] of sorted.entries()){
        if(op==='space'&&(i===0||i===sorted.length-1))continue
        const p=pos(r).slice()
        p[index]=op==='align'?target:round(start+(end-start)*i/(rows.length-1))
        changeField(t,r.name,'pos',r.base.pos,p)
    }
    act.drawInspector()
    await act.applyFields()
}
