/** The standalone motion tool and the IDE use the same graph format. */
export const compare = {
    '>':(a,b)=>a>b, '>=':(a,b)=>a>=b, '<':(a,b)=>a<b, '<=':(a,b)=>a<=b,
    '==':(a,b)=>a===b, '!=':(a,b)=>a!==b
};
export const operators = ['always','event',...Object.keys(compare)];
const bytes = name => new TextEncoder().encode(name).length;
const validLabel = name => typeof name==='string' && name!=='' && name!=='*' && bytes(name)<=128;
function requireFields(o, keys) {
    if (!o || typeof o!=='object' || Array.isArray(o) || Object.keys(o).some(k=>!keys.includes(k)))
        throw Error('文件中含有未知字段');
}
export function normalizeGraph(doc,clips) {
    const signals=new Map();
    const result=readTrack(doc,clips,signals,true);
    if ('layers' in doc) {
        if (!Array.isArray(doc.layers)||doc.layers.length>8) throw Error('最多 8 个叠加层');
        const seen=new Set();
        result.layers=doc.layers.map(item=>{
            requireFields(item,['name','root','feather','weight','additive','input','graph']);
            const layer={weight:1,feather:0,additive:false,...item};
            if (!validLabel(layer.name)||seen.has(layer.name)) throw Error('图层名为空、重复或过长');
            seen.add(layer.name);
            if (typeof layer.root!=='string'||!layer.root) throw Error('请选择根骨骼');
            if (!Number.isInteger(layer.feather)||layer.feather<0||layer.feather>256 ||
                !Number.isFinite(layer.weight)||layer.weight<0||layer.weight>1||
                typeof layer.additive!=='boolean') throw Error('请检查图层权重、羽化层数与混合方式');
            if ('input' in layer) {
                if (!validLabel(layer.input)||signals.get(layer.input)) throw Error('图层权重需要数值信号名');
                signals.set(layer.input,false);
            }
            layer.graph=readTrack(layer.graph,clips,signals,false);
            return layer;
        });
    }
    if (bytes(JSON.stringify(result))>1048576) throw Error('超出 1 MiB 的文件上限');
    return result;
}
function readTrack(doc,clips,signals,base) {
    const keys=['states','transitions','entry','version'];
    if(base) keys.push('layers');
    requireFields(doc,keys);
    if (doc.version!==1 || !Array.isArray(doc.states) || !doc.states.length || doc.states.length>256 ||
        !Array.isArray(doc.transitions) || doc.transitions.length>2048)
        throw Error('仅支持第 1 版，最多 256 个状态、2048 条过渡');
    const names=new Set();
    const states=doc.states.map((state,i)=>{
        requireFields(state,['name','clip','speed','loop','x','y']);
        const s={loop:true,speed:1,x:46+i%3*272,y:48+Math.floor(i/3)*164,...state};
        if (!validLabel(s.name) || names.has(s.name)) throw Error('状态名为空、过长或重复');
        names.add(s.name);
        if (typeof s.clip!=='string'||!s.clip) throw Error('请设置状态的动作片段');
        if (clips&&!clips.has(s.clip)) throw Error('模型中没有动作 '+s.clip);
        if (![s.x,s.y,s.speed].every(Number.isFinite) || !(s.speed>0 && s.speed<=100) || typeof s.loop!=='boolean')
            throw Error('请检查节点位置、循环和播放倍率');
        return s;
    });
    if (!names.has(doc.entry)) throw Error('请选择入口状态');
    const transitions=doc.transitions.map(edge=>{
        requireFields(edge,['from','to','fade','exit','test','input','value']);
        const e={exit:0,fade:0.12,test:'always',...edge};
        if (!(names.has(e.from)||e.from==='*') || !names.has(e.to) || e.from===e.to)
            throw Error('过渡需连接不同的状态');
        if (!operators.includes(e.test) || ![e.exit,e.fade].every(Number.isFinite) ||
            e.exit<0 || e.exit>1 || e.fade<0 || e.fade>60) throw Error('请检查过渡条件、退出比例和渐变秒数');
        if (e.test!=='always') {
            if (!validLabel(e.input)) throw Error('请填写信号名');
            const event=e.test==='event';
            if (signals.has(e.input) && signals.get(e.input)!==event) throw Error('事件和数值不能使用相同名称');
            signals.set(e.input,event);
            if (!event) {
                if (!('value' in e)) e.value=0;
                if (!Number.isFinite(e.value)) throw Error('请填写阈值');
            }
        }
        if ((e.test==='always' && 'input' in e) || (['always','event'].includes(e.test) && 'value' in e))
            throw Error('过渡含有多余的条件字段');
        return e;
    });
    if (signals.size>256) throw Error('超过 256 个信号');
    return {version:1,entry:doc.entry,states,transitions};
}
