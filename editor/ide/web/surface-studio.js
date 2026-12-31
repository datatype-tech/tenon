import {tr} from './project-language.js'
import {literals,validate} from './surface-data.js'

export const shapes={sphere:['Circle',tr('材质球','Material ball')],bevel:['Box',tr('倒角盒','Beveled box')],torus:['Orbit',tr('圆环体','Torus')],scene:['Layers',tr('当前关卡','Current level')]}
export const lights={soft:tr('柔光棚','Softbox'),sun:tr('午后','Afternoon'),night:tr('冷暖轮廓','Rim lighting')}
const setups={
    soft:[[.28,.34,.45],[.83,.88,.99],[1,.87,.72],[.6,.77,1],3.4,1.85,.032],
    sun:[[.21,.37,.72],[1,.8,.51],[1,.625,.346],[.565,.757,1],5.1,1.22,.048],
    night:[[.015,.029,.081],[.14,.2,.33],[1,.387,.134],[.24,.525,1],2.42,3.75,.012]
}
export function studio(path,props,shape='sphere',light='soft',rotation=0,tilt=0){
    validate(props)
    const level=path.split('/').at(-1).replace(/\.tnm$/,'')
    if(!/^[A-Za-z_]\w*$/.test(level)||!Object.hasOwn(lights,light))throw Error(tr('无法生成预览场景','Cannot build a preview scene'))
    const [top,sky,key,rim,power,back,floor]=setups[light]
    const azimuth=rotation*Math.PI/180,elevation=(11+tilt)*Math.PI/180
    const r=3.65*Math.cos(elevation)
    const pos=[Math.sin(azimuth)*r,.64+Math.sin(elevation)*3.65,Math.cos(azimuth)*r].map(n=>+n.toFixed(6))
    const model={bevel:'type=bevel; pos=0,0.657,0; rot=0,33,0; size=1,1,1;',
        torus:'type=torus; pos=0,0.737,0; rot=58,28,0; size=1.25,1.25,1.25; segments=96;',
        sphere:'type=sphere; pos=0,0.766,0; size=1.22,1.22,1.22; segments=96;'}[shape]
    if(!model)throw Error(tr('不支持的预览几何体','Unsupported preview mesh'))
    return `level ${level} {
    entity Lens { type=camera; pos=${pos}; target=0,0.64,0; fov=29.6; aperture=0.014; focus=3.65;
        exposure=0.18; contrast=1.035; saturation=0.97; vignette=0.27; bloom=0.08; }
    entity Sky { type=sky; zenith=${top}; horizon=${sky}; ground=0.08,0.073,0.071; }
    entity Key { type=sun; direction=0.58,-0.84,-0.44; color=${key}; intensity=${power}; angle=4; }
    entity Rim { type=sun; direction=-0.75,-0.38,0.71; color=${rim}; intensity=${back}; angle=2; }
    entity Left { type=rect; pos=-1.73,1.6,1.1; direction=1,-0.4,-0.54;
        color=${key}; intensity=2.75; width=0.64; height=1.75; }
    entity Right { type=rect; pos=1.89,1.4,-0.66; direction=-1,-0.26,0.35;
        color=${rim}; intensity=4.2; width=0.42; height=1.94; }
    entity Reflection { type=box; pos=-2.08,1.8,0.28; size=0.03,2.73,0.92; emission=2.6,2.45,2.13; }
    entity Strip { type=box; pos=2.28,1.6,-0.48; size=0.03,2.58,0.19; emission=1.85,2.14,2.76; }
    entity Back { type=bevel; pos=0,1.52,-3.1; size=15,3.18,0.26; color=0.04,0.048,0.065;
        pattern=stone; scale=1.65; tint=0.016,0.019,0.024; amount=0.51; roughness=0.6; }
    entity Glow { type=rect; pos=-1.4,0.23,-2.12; direction=0.15,0.52,-1;
        color=${rim}; intensity=1.25; width=2.05; height=0.25; }
    entity Flood { type=rect; pos=1.2,1.95,-2.2; direction=0,-0.3,-1;
        color=${key}; intensity=1.415; width=1.42; height=0.18; }
    entity Reveal { type=box; pos=0,0.18,-2.87; size=15,0.36,0.05;
        color=0.018,0.021,0.025; roughness=0.21; metallic=0.5; }
    entity Inset { type=box; pos=0,0.35,-2.848; size=15,0.013,0.05;
        color=0.047,0.052,0.075; roughness=0.33; metallic=0.97; }
    entity Sweep { type=plane; size=40,1,40; color=${floor},${floor},${floor};
        pattern=stone; scale=3.2; tint=0.028,0.033,0.042; amount=0.35; roughness=0.53; }
    entity Base { type=cylinder; pos=0,0.057,0; size=1.46,0.114,1.46;
        color=0.033,0.036,0.045; roughness=0.235; metallic=0.7; }
    entity Band { type=cylinder; pos=0,0.114,0; size=1.45,0.009,1.45;
        color=0.45,0.366,0.23; roughness=0.226; metallic=0.91; }
    entity Plinth { type=cylinder; pos=0,0.137,0; size=1.44,0.038,1.44;
        color=0.063,0.069,0.075; roughness=0.24; metallic=0.51; }
    entity Surface { type=material; ${literals(props)} }
    entity Subject { ${model} material=Surface; }
}
`
}
