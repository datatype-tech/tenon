import {tr,act,btn,el,span,input} from './core.js'
import {undo} from './editor.js'
import {materialPicker} from './land-materials.js'
import {initial} from './land-space.js'
import {tools,painting,maskTool} from './land-brush.js'

function slider(root,title,lo,hi,step,value,update,format){
    const head=el('label','land-slider row'),field=input(title,value,'range')
    const label=span(title),amount=span(format(value))
    field.min=lo;field.max=hi;field.step=step;field.value=value
    field.oninput=()=>{
        amount.textContent=format(+field.value)
        update(+field.value)
    }
    head.append(label,field,amount)
    root.append(head)
}

export function toolbar(v,root,stat){
    const header=el('div','row land-head'),rack=el('div','land-tools row'),panel=el('div','row land-panel')
    const hints=el('div','row land-status')
    const tip=span('','fill truncate')
    hints.append(stat,tip)
    const tree=btn('PanelLeft',tr('地形图层','Terrain layers'),()=>act.side('hierarchy',true))
    const settings=btn('SlidersHorizontal',tr('地形设置','Terrain settings'),()=>{v.select('world');act.inspect('auto',true)})
    const info=btn('PanelRight',tr('图层属性','Layer properties'),()=>act.inspect('auto',true))
    const home=btn('Scan',tr('适配地形','Fit terrain'),()=>{v.camera=initial();v.draw();refresh()})
    function toggle(name,title,pressed,change){
        const node=btn(name,title,()=>{change();v.draw();refresh()})
        node.setAttribute('aria-pressed',pressed())
        return node
    }
    const buttons=[]
    for(const [key,[icon,title]] of Object.entries(tools)){
        const b=btn(icon,title,()=>{
            v.tool=key
            if(key==='trails'){
                if(v.group!=='trails'&&v.data.trails.length)v.select('trails',0,0)
                else if(!v.data.trails.length)v.addTrail()
            }else if(v.group==='trails')v.select('world')
            refresh()
            v.draw()
        },title,'land-tool',15)
        b.dataset.landTool=key
        buttons.push(b)
    }
    rack.append(...buttons)
    function refresh(){
        const c=v.camera,b=v.brush,g=v.data
        const plot=toggle('Boxes',tr('显示散布实例','Show scatter'),()=>v.showPlots,()=>{v.showPlots=!v.showPlots})
        const water=g.water?[toggle('Eye',tr('显示水面','Show water'),()=>v.water,()=>{v.water=!v.water})]:[]
        const grid=toggle('Grid3x3',tr('地形网格','Terrain grid'),()=>v.grid,()=>{v.grid=!v.grid})
        const plan=toggle('Map',tr('切换俯视','Top view'),()=>c.plan,()=>{c.plan=!c.plan})
        header.replaceChildren(tree,settings,btn('Undo2',tr('撤销地形修改','Undo terrain edit'),()=>undo()),
            btn('Redo2',tr('重做地形修改','Redo terrain edit'),()=>undo(true)),el('span','fill'),...water,grid,plot,plan,home,info)
        for(const b of buttons){
            b.setAttribute('aria-pressed',v.tool===b.dataset.landTool)
            b.disabled=!v.tab.editable&&!['orbit','walk'].includes(b.dataset.landTool)
        }
        panel.replaceChildren()
        panel.classList.remove('walk-panel')
        v.walk.update()
        if(v.tool==='walk'){
            v.walk.show(panel)
            tip.textContent=tr('青色可通行 · 点两次测路线 · 右键旋转','Teal cells are open · Click twice to test · Right-drag to orbit')
        }else if(painting(v.tool)){
            if(v.tool==='paint')panel.append(materialPicker(v))
            const adjust=key=>n=>{b[key]=n;v.overlay()}
            const step=g.span/g.cells
            const pct=x=>Math.round(x*100)+'%'
            b.radius=Math.max(.75*step,Math.min(g.span,b.radius))
            slider(panel,tr('半径','Radius'),.75*step,g.span*.5,'any',b.radius,adjust('radius'),n=>n.toFixed(2)+' m')
            slider(panel,tr('强度','Strength'),.01,1,.01,b.power,adjust('power'),pct)
            slider(panel,tr('柔边','Softness'),0,1,.01,b.softness,adjust('softness'),pct)
            if(maskTool(v.tool))slider(panel,tr('目标','Target'),0,255,1,b.value,adjust('value'),n=>pct(n/255))
            if(v.tool==='level'){
                const target=input(tr('整平高度','Level'),b.target,'number')
                target.step='any'
                target.onchange=()=>{if(target.value&&target.validity.valid)b.target=+target.value}
                target.disabled=!b.lock
                const lock=input(tr('锁定高度','Lock height'),'','checkbox')
                lock.checked=b.lock
                lock.onchange=()=>{b.lock=lock.checked;target.disabled=!b.lock}
                const head=el('label','row')
                head.append(lock,span(tr('固定高度','Fixed height')),target)
                panel.append(head)
            }
            tip.textContent=tr('拖动绘制 · Shift 反向 · Esc 取消','Drag to paint · Shift to reverse · Esc to cancel')
        }else if(v.tool==='trails'){
            panel.append(btn('Plus',tr('添加路径','Add path'),v.addTrail,tr('添加路径','Add path'),'solid',14),
                span(tr('点地面延伸路径 · 拖动控制点 · Shift 调高','Click to extend · Drag a point · Shift to raise'),'small muted'))
            tip.textContent=tr('清除模式只影响散布范围','Erase affects scatter masks only')
        }else{
            panel.append(span(tr('拖动旋转 · Ctrl 拖动平移 · 滚轮或双指缩放','Drag to orbit · Ctrl-drag to pan · Scroll or pinch to zoom'),'muted small'))
            tip.textContent=g.scatter.some(a=>a.style==='model')?tr('蓝色方框表示模型位置','Blue boxes mark model positions'):tr('右键拖动画面可随时转动','Right-drag to orbit at any time')
        }
    }
    root.append(header,rack)
    return {panel,hints,refresh}
}
