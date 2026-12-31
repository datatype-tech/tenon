import {tr} from './project-language.js'
/** Schema shared by the scatter evaluator and its property editor. */
export const rules={
    height:[tr('高度','Height'),'low','high','fade'],slope:[tr('坡度','Slope'),'low','high','fade'],
    material:[tr('材质层','Surface layer'),'name'],paint:[tr('手绘权重','Painted weight')],trail:[tr('道路覆盖','Path coverage')],
    noise:[tr('柔和噪声','Smooth noise'),'scale','seed'],constant:[tr('常量','Constant'),'value'],
    multiply:[tr('相乘','Multiply'),'a','b'],max:[tr('取最大值','Maximum'),'a','b'],min:[tr('取最小值','Minimum'),'a','b'],
    subtract:[tr('相减','Subtract'),'a','b'],inverse:[tr('反相','Invert'),'a'],remap:[tr('重映射','Remap'),'a','low','high']
}

const check=(ok,label)=>{if(!ok)throw Error(tr('地形散布规则 · ','Terrain scatter rule · ')+label)}
const object=(x,keys,label)=>check(x&&typeof x==='object'&&!Array.isArray(x)&&
    Object.keys(x).every(key=>keys.includes(key)),label+tr(' · 属性错误',' · invalid property'))
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
const smooth=x=>x*x*(3-2*x)
function corner(x,z,seed){
    const h=(seed+x*374761393+z*668265263)%2147483647
    const k=(h*48271%2147483647)%65521
    return ((k*k*29+k*31+137)%65521)/65520
}
function noise(u,v,seed){
    const x=Math.floor(u),z=Math.floor(v),s=smooth(u-x),t=smooth(v-z)
    const a=corner(x,z,seed)*(1-s)+corner(x+1,z,seed)*s
    const b=corner(x,z+1,seed)*(1-s)+corner(x+1,z+1,seed)*s
    return a*(1-t)+b*t
}
function band(value,low,high,fade=0){
    const d=Math.max(low-value,value-high)
    return d<=0?1:d>=fade?0:smooth(1-d/fade)
}

function parameters(n,layers,ids){
    const {id,op,low,high,fade,scale,seed}=n
    check(Object.hasOwn(rules,op)&&typeof op==='string',id+tr(' · 未知操作',' · unknown operation'))
    const [, ...fields]=rules[op]
    object(n,['id','op',...fields],id)
    for(const key of ['a','b'])if(fields.includes(key))
        check(ids.has(n[key]),id+tr(' · 缺少输入 ',' · missing input ')+key.toUpperCase())
    const layer=layers.findIndex(p=>p.name===n.name)
    if(op==='height'||op==='slope'){
        const cap=op==='height'?20000:90
        check(finite(low,op==='height'?-cap:0,cap)&&finite(high,low,cap)&&
            (fade===undefined||finite(fade,0,cap)),id+tr(' · 范围或渐变无效',' · invalid range or falloff'))
    }else if(op==='material')check(layer>=0,id+tr(' · 找不到材质层',' · surface layer missing'))
    else if(op==='constant')check(finite(n.value,0,1),id+tr(' · 常量应在 0 到 1 之间',' · constant must be between 0 and 1'))
    else if(op==='noise')check(finite(scale,.01,10000)&&Number.isInteger(seed)&&finite(seed,1,2147483646),
        id+tr(' · 波长或种子无效',' · invalid wavelength or seed'))
    else if(op==='remap')check(finite(low,0,1)&&finite(high,low,1)&&low<high,id+tr(' · 输入范围无效',' · invalid input range'))
    return {a:ids.get(n.a),b:ids.get(n.b),layer,alpha:layers[layer]?.visible?layers[layer].opacity:0}
}

/** Validate all branches and generate a schedule for the requested output only.
 * @param filter Graph stored on one scatter layer.
 * @param data Normalized terrain containing named coating layers.
 * @param g Rasterized terrain, omitted for validation.
 * @param preview Optional intermediate node for the map.
 * @return Reusable evaluator with a scratch buffer local to this graph.
 */
export function compileFilter(filter,data,g,preview){
    object(filter,['nodes','output'],tr('规则图','Rule graph'))
    const {nodes,output}=filter,ids=new Map()
    check(Array.isArray(nodes)&&nodes.length>=1&&nodes.length<=24,tr('节点数量须为 1 至 24','Use 1 to 24 nodes'))
    nodes.forEach((n,i)=>{
        check(typeof n?.id==='string'&&/^[A-Za-z_]\w{0,39}$/.test(n.id)&&!ids.has(n.id),
            tr('节点 ','Node ')+(i+1)+tr(' · 名称无效或重复',' · invalid or duplicate name'))
        ids.set(n.id,i)
    })
    check(ids.has(output)&&ids.has(preview??output),tr('请选择输出节点','Choose an output node'))
    const code=nodes.map((n,i)=>({...n,i,...parameters(n,data.surface?.layers??[],ids)}))
    const seen=new Uint8Array(nodes.length),order=[],root=ids.get(preview??output)
    function visit(i,active){
        if(i===undefined||seen[i]===2)return
        const n=code[i]
        check(!seen[i],n.id+tr(' · 不能循环连接',' · cyclic connection'))
        seen[i]=1
        visit(n.a,active)
        visit(n.b,active)
        seen[i]=2
        if(active)order.push(n)
    }
    visit(root,true)
    for(let i=0;i<nodes.length;i++)visit(i,false)
    if(!g)return
    const w=new Float64Array(code.length)
    return (x,z,y,up,pixel)=>{
        for(const n of order){
            const {i,op,a,b,low,high,fade}=n
            switch(op){
                case 'height':w[i]=band(y,low,high,fade);break
                case 'slope':w[i]=band(Math.acos(Math.min(1,up))*180/Math.PI,low,high,fade);break
                case 'material':w[i]=g.layers[n.layer][pixel]*n.alpha/255;break
                case 'paint':w[i]=g.paint[pixel]/255;break
                case 'trail':w[i]=g.paths[pixel];break
                case 'noise':w[i]=noise((x+g.span*.5)/n.scale,(z+g.span*.5)/n.scale,n.seed);break
                case 'constant':w[i]=n.value;break
                case 'inverse':w[i]=1-w[a];break
                case 'remap':w[i]=Math.max(0,Math.min(1,(w[a]-low)/(high-low)));break
                case 'multiply':w[i]=w[a]*w[b];break
                case 'min':w[i]=Math.min(w[a],w[b]);break
                case 'max':w[i]=Math.max(w[a],w[b]);break
                case 'subtract':w[i]=Math.max(0,w[a]-w[b]);break
            }
        }
        return w[root]
    }
}
