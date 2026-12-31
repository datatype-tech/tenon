/** Project probes run before a Bid statement. Named script checkpoints
 * run at tick boundaries and are also available in exported games. */
import {statements,atCursor,keyOf} from './bid-statements.js'
import {toggle,resolved,visibleStop} from './source-session.js'
import {StateField,StateEffect,RangeSetBuilder,GutterMarker,gutter,Decoration,EditorView} from './vendor.js'
import {index,scripts,mask} from './symbols.js'
import {tr as uiText,act,state as S,base,source,el,toast,demo,guard} from './core.js'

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

export function toggleAtCursor(watch=false,edit=false) {
    const tab=S.tab
    const ability=tab?.abilities
    if(tab?.kind==='abilities'&&tab.mode!=='source'&&ability?.section==='abilities'&&ability.data)
        return act.togglePoint('ability.'+ability.data.abilities[ability.index].id,watch)
    if(tab?.kind==='behavior'&&tab.mode!=='source'&&tab.behavior?.selected)
        return act.togglePoint('ai.'+tab.behavior.selected,watch)
    if(tab?.kind==='logic'&&tab.mode!=='source'&&tab.logic?.selected)
        return act.togglePoint('logic.'+tab.logic.selected,watch)
    if(tab?.kind==='script'&&tab.editable&&tab.cm) {
        const line=tab.cm.doc.lineAt(tab.cm.selection.main.head).number
        const entry=points(tab.path).find(p=>p.line===line)
        if(entry&&(!edit||demo))return act.togglePoint(entry.point,watch)
        if(!demo){
            const site=atCursor(tab.path,line,tab.cm.selection.main.head)
            if(site)return toggle(site,watch,edit)
            act.side('debug')
            return toast(uiText('请在带花括号的函数体内，选择语句起始行。','Select the first line of a statement in a braced function body.'))
        }
        toast(uiText('请在有圆点的行设置断点。输入 watch 并按 Ctrl Space 可插入检查点。','Set a breakpoint on a dotted line. Type watch and press Ctrl Space to insert a checkpoint.'))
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
        mark.title=this.point+' · '+({off:uiText('设置断点','Set breakpoint'),break:uiText('移除断点','Remove breakpoint'),watch:uiText('已观察','Watching')}[this.mode])+uiText(' · F9 · Shift 点击观察',' · F9 · Shift-click to watch')
        mark.setAttribute('aria-label',mark.title)
        mark.setAttribute('aria-pressed',this.mode!=='off')
        mark.onmousedown=e=>e.preventDefault()
        mark.onclick=e=>{e.preventDefault();act.togglePoint(this.point,e.shiftKey)}
        return mark
    }
}

class Site extends Marker {
    constructor(site,mode,hit){super(keyOf(site),mode,hit);this.site=site}
    eq(other){return this.site===other.site&&super.eq(other)}
    toDOM(){
        const node=super.toDOM()
        delete node.dataset.point
        node.dataset.site=this.site.line
        node.classList.add('source-stop')
        node.title=this.site.owner+uiText('() · F9 断点 · Shift 点击观察 · 右键设置变量','() · F9 breakpoint · Shift-click to watch · Right-click for variables')
        node.setAttribute('aria-label',uiText('语句断点 · 第 '+this.site.line+' 行','Statement breakpoint · Line '+this.site.line))
        node.onclick=guard(e=>toggle(this.site,e.shiftKey,e.altKey))
        node.oncontextmenu=e=>{e.preventDefault();guard(toggle)(this.site,false,true)}
        return node
    }
}
export function gutterFor(tab) {
    function build({doc}){
        const markers=new RangeSetBuilder(),lines=new RangeSetBuilder()
        const text=doc.toString(),hit=S.probeHit
        const rows=new Map()
        for(const {point,line} of points(tab.path,text)){
            if(rows.has(line))continue
            const current=hit?.path===tab.path&&hit.point===point&&hit.line===line
            rows.set(line,new Marker(point,selectedMode(point),current))
        }
        if(!demo){
            const items=statements(tab.path,text),enabled=resolved(tab.path,items),paused=visibleStop(tab.path,text)
            for(const site of items){
                const rule=enabled.get(site.from)
                const current=paused?.from===site.from
                const previous=rows.get(site.line)
                if(previous&&(previous.hit||!rule&&!current))continue
                rows.set(site.line,new Site(site,rule?rule.watch?'watch':'break':'off',current))
            }
        }
        for(const [line,marker] of [...rows].sort(([a],[b])=>a-b)){
            const pos=doc.line(line).from
            const current=marker.hit
            markers.add(pos,pos,marker)
            if(current)lines.add(pos,pos,Decoration.line({class:'probe-line'}))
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
