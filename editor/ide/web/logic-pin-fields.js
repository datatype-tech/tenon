import {tr,el,span,btn} from './core.js'
import {producerField} from './logic-value-fields.js'
import {types} from './logic-data.js'
import {newParameter} from './logic-parameters.js'

/** Group a parameter name, type and editable value with its own reset or remove action. */
function card(box,label,extra){
    const panel=el('div','logic-parameter stack')
    const row=el('div','row')
    const name=span(label,'mono fill truncate')
    name.title=label
    row.append(name,span(extra,'small muted'))
    panel.append(row)
    box.append(panel)
    return {row,panel}
}

export function parameterFields(root,v,n,group,field){
    const params=n.params||[]
    const box=group(root,'SquareFunction',tr('命名参数','Named inputs'),(params.length+1)+' / 8')
    function save(rows){v.edit(n.id,{params:rows.length?rows:undefined})}
    for(const [i,p] of params.entries()){
        const {row,panel}=card(box,p.key,'#'+(i+2))
        const id='param-'+i+'-'
        const remove=btn('Trash2',tr('移除参数 ','Remove input ')+p.key,
            ()=>save(params.filter(q=>q!==p)),'','tiny',13)
        remove.disabled=!v.tab.editable
        row.append(remove)
        const set=key=>value=>save(params.map(q=>q===p?{...p,[key]:value}:q))
        field(panel,tr('参数名','Name'),id+'key',null,p.key,set('key'))
        field(panel,tr('类型','Type'),id+'input',Object.entries(types),p.input??'number',set('input'))
        field(panel,tr('默认值','Default'),id+'value',null,p.value??0,set('value'))
    }
    const add=btn('Plus',tr('添加命名参数','Add named input'),
        ()=>save(newParameter(v.data.nodes,n)),tr('添加参数','Add input'),'solid',14)
    add.disabled=!v.tab.editable||params.length>=7
    box.append(add)
}

/** A blank number inherits the current default. Zero is an explicit override. */
export function argumentFields(root,v,n,group,field){
    const fn=v.data.nodes.find(node=>node.id===n.key)
    if(!fn.params?.length)return
    const box=group(root,'SquareFunction',tr('命名实参','Named arguments'),fn.id)
    const args=n.args||[]
    for(const [i,p] of fn.params.entries()){
        const id='arg-'+i+'-',arg=args.find(a=>a.key===p.key)
        const {row,panel}=card(box,p.key,types[p.input??'number'])
        function commit(patch){
            const next=args.filter(q=>q.key!==p.key)
            if(patch)next.push({key:p.key,...patch})
            v.edit(n.id,{args:next.length?next:undefined})
        }
        const reset=btn('RotateCcw',tr('恢复默认值 ','Restore default ')+p.key,()=>commit(null),'','tiny',13)
        reset.disabled=!arg||!v.tab.editable
        row.append(reset)
        producerField(panel,v,n,field,{slot:'arg-'+p.key,row:arg,type:p.input??'number'},id+'wire')
        const shown=v.trace?.calls.get(n.id)?.inputs?.get(p.key)
        if(shown!==undefined)panel.append(span(tr('本帧输入  ','This frame  ')+shown,'small bright mono'))
        if(arg?.wire)continue
        const source=field(panel,tr('来源变量','Variable'),id+'source',null,arg?.source??'',
            value=>commit(value?{source:value}:null))
        source.placeholder=tr('留空使用数值','Leave blank to use a value')
        if(!arg?.source){
            const amount=field(panel,tr('数值','Value'),id+'value',null,arg?.value??'',
                value=>commit(value===''?null:{value}))
            amount.placeholder=tr('默认 ','Default ')+(p.value??0)
            amount.required=false
        }
    }
}
