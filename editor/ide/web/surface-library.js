// Linear values for Tenon's PBR inputs. Presets replace all surface channels,
// never the entity's geometry, transforms or application data.
export const finishes=[
    ['缎面黄铜',{color:[.82,.486,.17],metallic:.93,roughness:.235}],
    ['拉丝钢',{color:[.49,.542,.59],metallic:.99,roughness:.31}],
    ['黑钛',{color:[.061,.07,.092],metallic:.91,roughness:.245}],
    ['赤铜',{color:[.895,.315,.169],metallic:.99,roughness:.18}],
    ['白瓷',{color:[.81,.791,.721],roughness:.165,ior:1.54}],
    ['烟灰玻璃',{color:[1,1,1],roughness:.04,transmission:.992,ior:1.51,
        attenuation_color:[.43,.55,.63],attenuation_distance:.82}],
    ['琥珀',{color:[1,1,.96],roughness:.065,transmission:.982,ior:1.545,
        attenuation_color:[.98,.465,.12],attenuation_distance:.68}],
    ['饰面石',{color:[.69,.614,.5],pattern:'strata',scale:2.85,tint:[.144,.129,.095],amount:.48,roughness:.32}],
    ['黑曜岩',{color:[.073,.084,.095],pattern:'stone',scale:2.4,tint:[.012,.015,.018],amount:.89,roughness:.225}],
    ['胡桃木',{color:[.26,.103,.036],pattern:'wood',scale:1.9,tint:[.037,.018,.009],amount:.86,roughness:.36}],
    ['雾面砖',{color:[.46,.49,.459],pattern:'tile',scale:2.4,tint:[.031,.029,.028],amount:.97,roughness:.46}],
    ['灯芯',{color:[1,.71,.281],emission:[5.2,2.75,.84],roughness:.33}]
]
export const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4
export const srgb=c=>c<=.0031308?c*12.92:1.055*c**(1/2.4)-.055
export function toHex(values){
    return '#'+values.map(v=>Math.round(255*srgb(Math.max(0,Math.min(1,v)))).toString(16).padStart(2,'0')).join('')
}
export function fromHex(text){
    if(!/^#[0-9a-f]{6}$/i.test(text))throw Error('请输入六位十六进制颜色')
    return [1,3,5].map(i=>+linear(parseInt(text.slice(i,i+2),16)/255).toFixed(6))
}
