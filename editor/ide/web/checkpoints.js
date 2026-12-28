// Map Bid's explicit script probes to source positions. Engine rules are
// evaluated at the end of a tick, so another line cannot be a breakpoint.
import {StateField,StateEffect,RangeSetBuilder,GutterMarker,gutter,Decoration,EditorView} from './vendor.js'
import {index,scripts,mask} from './symbols.js'
import {act,state as S,base,source,el,toast} from './core.js'

export const refreshProbes=StateEffect.define()
export const selectedMode=name=>S.debug?.rule?.split(':')[0]===name?S.debug.mode:'off'
const checkpoint=/^(?:import\s*\(\s*"(?:tenon\.)?engine\.debug\.script"\s*\)|\w+)\s*\.\s*mark\s*\(\s*"([\w.-]{1,80})"\s*,/
const traceModule=/^(?:tenon\.)?engine\.debug\.script$/

export function points(path,text=source(path)) {
    if(!text||path.startsWith('$sdk/'))return []
    const info=index(path,text)
    if(info.points)return info.points
    const result=[]
    for(const sym of info.symbols) {
        if(sym.name==='step'&&sym.type==='function'&&sym.owner&&
            ['begin','draw'].every(name=>info.symbols.some(f=>f.name===name&&f.owner===sym.owner))){
            result.push({path,point:'step',line:sym.line,column:sym.column})
        }
    }
    if(info.imports.some(item=>traceModule.test(item.name))) {
        const masked=mask(text)
        const calls=/\b(import\s*\(\s*\)|[A-Za-z_]\w*)\s*\.\s*mark\s*\(/g
        let prev=0,line=1
        for(const match of masked.matchAll(calls)){
            const alias=match[1]
            if(!alias.includes('(')&&!traceModule.test(info.fields.get(alias)?.import))continue
            const args=text.slice(match.index,match.index+600).match(checkpoint)
            if(!args)continue
            line+=text.slice(prev,match.index).split('\n').length-1
            prev=match.index
            result.push({path,point:args[1],line,column:prev-text.lastIndexOf('\n',prev-1)})
        }
    }
    return info.points=result.sort((a,b)=>a.line-b.line||a.column-b.column)
}

export const projectPoints=()=>scripts().flatMap(path=>points(path))
export function locationOf(record) {
    const all=projectPoints().filter(p=>p.point===record.point)
    const exact=all.filter(p=>p.path===record.file)
    const matches=exact.length?exact:all.filter(p=>base(p.path)===record.file)
    if(matches.length===1)return matches[0]
    if(!matches.length&&all.length===1)return all[0]
    const paths=scripts().filter(p=>p===record.file||base(p)===record.file)
    if(paths.length===1)return {path:paths[0],line:record.line||1,column:1}
}

export function toggleAtCursor(watch=false) {
    const tab=S.tab
    if(tab?.kind==='script'&&tab.editable&&tab.cm) {
        const line=tab.cm.doc.lineAt(tab.cm.selection.main.head).number
        const entry=points(tab.path).find(p=>p.line===line)
        if(entry)return act.togglePoint(entry.point,watch)
        toast('请在有圆点的行设置断点。输入 watch 并按 Ctrl Space 可插入检查点。')
    }
    act.side('debug')
}

class Marker extends GutterMarker {
    constructor(point,mode,hit){super();Object.assign(this,{point,mode,hit})}
    eq(other){return this.point===other.point&&this.mode===other.mode&&this.hit===other.hit}
    toDOM(){
        const mark=el('button','probe-marker '+this.mode+(this.hit?' hit':''))
        mark.type='button'
        mark.tabIndex=-1
        mark.dataset.point=this.point
        mark.title=this.point+' · '+({off:'设置断点',break:'移除断点',watch:'已观察'}[this.mode])+' · F9 · Shift 点击观察'
        mark.setAttribute('aria-label',mark.title)
        mark.setAttribute('aria-pressed',this.mode!=='off')
        mark.onmousedown=e=>e.preventDefault()
        mark.onclick=e=>{e.preventDefault();act.togglePoint(this.point,e.shiftKey)}
        return mark
    }
}

export function gutterFor(tab) {
    function build({doc}){
        const markers=new RangeSetBuilder(),lines=new RangeSetBuilder()
        const hit=S.probeHit
        let last=-1
        for(const {point,line} of points(tab.path,doc.toString())){
            if(last===line)continue
            const pos=doc.line(line).from
            const current=hit?.path===tab.path&&hit.point===point&&hit.line===line
            markers.add(pos,pos,new Marker(point,selectedMode(point),current))
            if(current)lines.add(pos,pos,Decoration.line({class:'probe-line'}))
            last=line
        }
        return {markers:markers.finish(),lines:lines.finish()}
    }
    const field=StateField.define({
        create:build,
        update(value,tr){return tr.docChanged||tr.effects.some(e=>e.is(refreshProbes))?build(tr.state):value},
        provide:f=>EditorView.decorations.from(f,v=>v.lines)
    })
    return [field,gutter({class:'cm-probes',markers:v=>v.state.field(field).markers})]
}
