import {tr} from './project-language.js'
import {inspectGraph} from './paint-schema.js'
import {insert,material,outputId,recipe} from './paint-model.js'

/** Edits stay in a private draft. A rejected edge never mutates an accepted history entry. */
export function session(base,changed,fail){
    const first=structuredClone(base.surface_graph||recipe('base',base))
    const stack=[{graph:first,selected:outputId}]
    let cursor=0
    const v={base,selected:outputId,link:'',graph:first,solo:false,edit,connect,select,start,press,undo,
        info:inspectGraph(first,base,true),
        canUndo:()=>cursor>0,canRedo:()=>cursor+1<stack.length,
        dirty:()=>cursor!==0,
        move:(id,x,y)=>update(id,{x,y}),update,
        add:(op,copy=false)=>{if(edit(g=>insert(g,op,v.canvas.center(),v.selected,copy)))v.canvas.focus(v.selected)}}
    function start(id){
        v.link=id
        v.canvas.highlight()
        v.hint(id?tr('已选择 ','Selected ')+id+tr(' · 点击目标输入端，Esc 取消',' · Click an input or press Esc to cancel'):'')
    }
    function select(id,focus=false){
        v.selected=id
        v.link=''
        if(id===outputId)v.solo=false
        changed(false)
        if(focus)v.canvas.focus(id)
    }
    function update(id,patch){
        edit(g=>{
            Object.assign(g.nodes.find(n=>n.id===id),patch)
            return id
        })
    }
    function connect(id,key,source){
        return edit(g=>{
            const obj=id===outputId?g.outputs:g.nodes.find(n=>n.id===id)
            if(source)obj[key]=source
            else delete obj[key]
            return id
        })
    }
    function press(id,key){
        if(key==='out')start(v.link===id?'':id)
        else if(v.link)connect(id,key,v.link)
        else{
            select(id)
            v.fields.querySelector('[data-key="'+key+'"]')?.focus({preventScroll:true})
        }
    }
    function restore(){
        const entry=stack[cursor]
        v.graph=entry.graph;v.selected=entry.selected;v.link=''
        v.info=inspectGraph(v.graph,base,true)
        if(v.selected===outputId)v.solo=false
        changed(true)
    }
    function undo(by){
        if(!stack[cursor+by])return
        cursor+=by
        restore()
    }
    function edit(change){
        const g=structuredClone(v.graph)
        try{
            const selected=change(g)||v.selected
            inspectGraph(g,base,true)
            if(selected!==outputId&&!g.nodes.some(n=>n.id===selected))throw Error(tr('请重新选择节点','Select a node again'))
            if(JSON.stringify(g)===JSON.stringify(v.graph)){select(selected);return true}
            stack[cursor].selected=v.selected
            stack.splice(cursor+1)
            stack.push({graph:g,selected})
            if(stack.length>81)stack.splice(1,1)
            cursor=stack.length-1
            restore()
            return true
        }catch(e){
            restore()
            fail(e.message)
            return false
        }
    }
    return v
}

export function previewMaterial(v,graph=v.graph){
    if(v.solo&&v.selected!==outputId){
        const props={color:[1,1,1],roughness:.58}
        for(const key of ['albedo_map','metal_rough_map','emissive_map','opacity_map'])
            if(v.base[key]&&!v.base[key].toLowerCase().endsWith('.tvt'))props[key]=v.base[key]
        props.surface_graph={...graph,outputs:{color:v.selected}}
        return props
    }
    return material(v.base,Object.keys(graph.outputs).length?graph:null)
}
