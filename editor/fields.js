const colliders={none:'不阻挡',terrain:'地形高度场',box:'盒子',sphere:'球体',cylinder:'圆柱体',capsule:'胶囊体'};
const climates={off:'关闭',clear:'晴朗',sunset:'日落',cloudy:'多云',rain:'雨',storm:'雷雨',snow:'雪',fog:'雾',auto:'自动'};
const localLabels={
    climate:'天气',fog_start:'起雾距离',fog_color:'雾色',
    collider:'形状',collider_size:'尺寸',collider_offset:'偏移',
    normal_scale:'法线强度',occlusion_strength:'遮蔽强度',
    segments:'环向分段',attenuation_color:'介质透光色',attenuation_distance:'参考厚度',
    indirect:'间接光权重',pos:'位置',rot:'旋转 °',size:'缩放',target:'目标点',up:'上方向',direction:'方向',color:'颜色',emission:'自发光',
    tint:'染色',metallic:'金属度',roughness:'粗糙度',transmission:'透射率',ior:'折射率',opacity:'不透明度',cutoff:'裁切阈值',
    scale:'纹理缩放',amount:'强度',fov:'视角 °',aperture:'光圈半径',focus:'焦平面',ortho:'正交高度',
    exposure:'曝光 EV',contrast:'对比度',saturation:'饱和度',vignette:'暗角',bloom:'辉光',intensity:'强度',
    range:'范围',radius:'半径',scattering:'体积散射',angle:'角度 °',inner:'内锥角 °',outer:'外锥角 °',width:'宽度',height:'高度',
    yaw:'旋转 °',near:'近裁剪',far:'远裁剪',temperature:'冷暖',fog:'雾密度',hour:'时间',ground:'地面',zenith:'天顶',horizon:'地平线'
};
/** Shared by the standalone scene editor and the project inspector.
 * Labels are presentation-only. The serialized TML fields and option values never change.
 */
const english={
    climate:'Weather',fog_start:'Fog start',fog_color:'Fog color',
    collider:'Shape',collider_size:'Size',collider_offset:'Offset',
    normal_scale:'Normal gain',occlusion_strength:'Occlusion',
    segments:'Segments',attenuation_color:'Attenuation',attenuation_distance:'Thickness',
    indirect:'Indirect',pos:'Position',rot:'Rotation °',size:'Scale',target:'Target',up:'Up',
    direction:'Direction',color:'Color',emission:'Emission',tint:'Tint',metallic:'Metallic',
    roughness:'Roughness',transmission:'Transmission',ior:'IOR',opacity:'Opacity',cutoff:'Cutoff',
    scale:'UV scale',amount:'Amount',fov:'FOV °',aperture:'Aperture',focus:'Focus',ortho:'Ortho height',
    exposure:'EV',contrast:'Contrast',saturation:'Saturation',vignette:'Vignette',bloom:'Bloom',
    intensity:'Intensity',range:'Range',radius:'Radius',scattering:'Scattering',angle:'Angle °',
    inner:'Inner °',outer:'Outer °',width:'Width',height:'Height',yaw:'Yaw °',near:'Near plane',
    far:'Far plane',temperature:'Warmth',fog:'Fog density',hour:'Time',ground:'Ground',zenith:'Zenith',
    horizon:'Horizon'
};
const colliderNames={none:'None',terrain:'Heightfield',box:'Box',sphere:'Sphere',cylinder:'Cylinder',capsule:'Capsule'};
const weather={off:'Off',clear:'Clear',sunset:'Sunset',cloudy:'Cloudy',rain:'Rain',storm:'Storm',snow:'Snow',fog:'Fog',auto:'Auto'};
const palette=['color','emission','tint','attenuation_color','zenith','ground','horizon','fog_color'];
const shapes=['cube','box','bevel','plane','sphere','ring','torus','triangle','cylinder'];
const lamps=['sun','light','spot','rect','point'];
const axes=['X','Y','Z'];
const linear=s=>s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const hex=rgb=>'#'+rgb.map(x=>Math.round(Math.min(1,Math.max(0,srgb(x)))*255).toString(16).padStart(2,'0')).join('');

export function defaults(e,camera,navigation=false) {
    const v=e.properties||{}, type=v.type||e.kind, local=e.local, fields={};
    if(type!=='material' && type!=='sky') {
        fields.pos=[local[3],local[7],local[11]];
        if(type!=='camera' && !lamps.includes(type)) {
            fields.rot=[0,0,0];
            fields.size=[1,1,1];
        }
    }
    if(type==='camera') Object.assign(fields,{target:camera.target,fov:camera.fov,
        aperture:camera.aperture,focus:camera.focus,ortho:0,near:.001,far:10000,exposure:0,
        temperature:0,saturation:1,contrast:1,vignette:0,bloom:0,fog:.008});
    if(type==='sun') Object.assign(fields,{angle:.5});
    if(type==='rect') Object.assign(fields,{width:1,height:1});
    if(['spot','sun','rect'].includes(type)) fields.direction=[0,-1,0];
    if(type==='spot') Object.assign(fields,{inner:15,outer:30});
    if(['spot','point','light'].includes(type)) Object.assign(fields,{radius:0,range:1000,scattering:0});
    if(lamps.includes(type)) Object.assign(fields,{color:[1,1,1],intensity:1});
    if(type==='sky') Object.assign(fields,{climate:v.climate??'off',fog_start:2.6,fog_color:[.67,.81,.94]});
    if(type==='sky' && v.irradiance) fields.indirect=1;
    if(type==='sky' && v.environment) Object.assign(fields,{yaw:0,exposure:0});
    const shape=v.mesh||type;
    if(['sphere','torus'].includes(shape)) fields.segments=64;
    if(['cylinder','ring'].includes(shape)) fields.segments=128;
    if(!v.material && !v.material_file && (type==='material' || shapes.includes(v.mesh||type)))
        Object.assign(fields,{color:[.6,.6,.6],metallic:0,roughness:.5,transmission:0,ior:1.5,emission:[0,0,0]});
    if(!v.material && v.transmission>0) {
        fields.attenuation_distance=1;
        if(v.attenuation_distance) fields.attenuation_color=[1,1,1];
    }
    if(v.normal_map) fields.normal_scale=1;
    if(v.occlusion_map) fields.occlusion_strength=1;
    if(navigation && fields.size) {
        const auto=['box','cube','bevel'].includes(shape)?'box':['terrain','sphere','cylinder'].includes(shape)?shape:'none';
        fields.collider=v.collider??auto;
        fields.collider_size=[1,1,1];
        fields.collider_offset=[0,0,0];
    }
    for(const [k,x] of Object.entries(v)) {
        if(k.startsWith('collider') && (!Object.hasOwn(fields,k)||k==='collider'))continue;
        if(Object.hasOwn(localLabels,k) && (typeof x==='number' ||
            (Array.isArray(x) && x.length===3 && x.every(Number.isFinite)))) fields[k]=x;
    }
    return fields;
}

export function controls(doc,container,e,model,patch,change,focus,navigation=false) {
    const en=doc.documentElement?.lang==='en',labels=en?english:localLabels;
    const shared=en?'Shared material':'共享材质';
    function el(tag,text='') {
        const node=doc.createElement(tag);
        node.textContent=text;return node;
    }
    const v=e.properties||{};
    const data=defaults(e,model.camera,navigation);
    const row=el('div');row.className='field-title';
    row.append(el('h3',e.name),el('small',v.type||e.kind));
    container.append(row);
    for(const [key,base] of Object.entries(data)) {
        const line=el('div');line.className='field';
        const caption=el('span',labels[key]);caption.title=key;
        line.append(caption);
        const vector=Array.isArray(base);
        const value=Object.hasOwn(patch,key)?patch[key]:base;
        if(key==='collider'||key==='climate'){
            const select=el('select');
            select.name=key;select.setAttribute('aria-label',key==='climate'?(en?'Weather':'场景天气'):(en?'Collider shape':'导航碰撞体形状'));
            for(const [shape,label] of Object.entries(key==='climate'?(en?weather:climates):(en?colliderNames:colliders))) {
                if(shape==='terrain'&&(v.mesh||v.type||e.kind)!=='terrain')continue;
                const opt=el('option',label);opt.value=shape;select.append(opt);
            }
            select.value=value;
            select.onchange=()=>{
                line.classList.toggle('changed',select.value!==base);
                change(e.name,key,base,select.value);
            };
            line.append(select);container.append(line);continue;
        }
        const values=vector?value.slice():[value];
        const tinted=vector && palette.includes(key);
        let color;
        const inputs=[];
        function send(index) {
            const result=vector?values.slice():values[0];
            line.classList.toggle('changed',JSON.stringify(result)!==JSON.stringify(base));
            line.classList.toggle('invalid',!values.every(n=>Number.isFinite(n)&&(key!=='collider_size'||n>0)));
            change(e.name,key,base,result,index);
        }
        if(tinted) {
            color=el('input');color.type='color';color.value=hex(values);
            color.setAttribute('aria-label',labels[key]+(en?' palette':'色板'));
            color.oninput=()=>{
                for(let i=0;i<3;i++) {
                    const byte=parseInt(color.value.slice(1+i*2,3+i*2),16);
                    values[i]=+linear(byte/255).toFixed(5);
                    inputs[i].value=values[i];
                }
                send();
            };
            caption.append(color);
        }
        for(let i=0;i<values.length;i++) {
            const input=el('input');
            input.type='number';input.step=key==='rot'||key==='fov'||key==='yaw'?1:.01;
            if(key==='segments') Object.assign(input,{min:8,max:256,step:8});
            input.name=key+(vector?'.'+i:''); input.title=input.name;
            input.setAttribute('aria-label',labels[key]+(vector?' '+(tinted?'RGB'[i]:axes[i]):''));
            input.value=Number.isFinite(values[i])?+values[i].toFixed(6):'';
            input.oninput=()=>{
                values[i]=input.valueAsNumber;
                if(color && values.every(Number.isFinite)) color.value=hex(values);
                send(i);
            };
            input.ondblclick=()=>input.select();
            inputs.push(input);
            line.append(input);
        }
        line.classList.toggle('changed',Object.hasOwn(patch,key));
        container.append(line);
    }
    if(v.material) {
        const line=el('div');line.className='field';
        const select=el('select');select.name='material';select.setAttribute('aria-label',shared);
        const assigned=patch.material??v.material;
        for(const item of model.entities) {
            if(item.properties?.type!=='material' || item.handle>e.handle) continue;
            const opt=el('option',item.name);
            opt.selected=item.name===assigned;select.append(opt);
        }
        select.onchange=()=>change(e.name,'material',v.material,select.value);
        const edit=el('button',en?'Find':'定位');edit.title=en?'Open shared material':'打开共享材质';
        edit.onclick=()=>focus(select.value);
        line.append(el('span',shared),select,edit);container.append(line);
    }
    for(const source of [v.src,v.environment,v.irradiance]) if(source) {
        const path=el('p',source);
        path.className='source';container.append(path);
    }
}
