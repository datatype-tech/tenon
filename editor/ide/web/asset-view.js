import {tr,$,act,el,blank,base,typeOf,names,bytes,url} from './core.js'
import {picture} from './thumbnails.js'
import {showGrid} from './grid-view.js'
import {showLandscape,createLandscape} from './land-editor.js'
import {showPhysics,createPhysics} from './physics-editor.js'
import {showEffect,createEffect} from './fx-editor.js'
import {showMatch} from './match-editor.js'
import {showRig} from './rig-editor.js'
import {showMaterial} from './surface-tab.js'
import {createMaterial,useMaterial} from './surface-files.js'
import {openAbilities,showAbilities} from './ability-editor.js'
import {openBehavior,showBehavior} from './behavior-editor.js'
import {openLogic,showLogic} from './logic-editor.js'
import {openGraphics,showGraphics} from './graphics-editor.js'
import {openHUD,showHUD} from './hud-editor.js'
import {showControls,openControls} from './input-editor.js'
import {showLantern} from './lantern-editor.js'
import {showNavigation} from './route-view.js'
import {showTimeline} from './timeline.js'
import {showAudio} from './audio-editor.js'
import {showMotion} from './motion.js'
import {showModel} from './model.js'
import {showTVG} from './tvg-panel.js'
import {attachImage} from './image-view.js'
let dispose,sequence=0
Object.assign(act,{createLandscape,createPhysics,createEffect,createMaterial,useMaterial,openLogic,openBehavior,openAbilities,openGraphics,openHUD,openControls})

export function hideAsset(){
    dispose?.()
    dispose=null;sequence++
    $('viewer').replaceChildren()
}

export async function viewAsset(t) {
    const target=$('viewer')
    const href=url('media',t.path),kind=typeOf(t),id=++sequence
    dispose?.();dispose=null
    target.replaceChildren()
    if(kind==='world'){dispose=showGrid(t,target);return}
    if(kind==='terrain'){dispose=showLandscape(t,target);return}
    if(kind==='physics'){dispose=showPhysics(t,target);return}
    if(kind==='effect'){dispose=showEffect(t,target);return}
    if(kind==='match'){dispose=showMatch(t,target);return}
    if(kind==='rig'){dispose=showRig(t,target);return}
    if(kind==='material'){dispose=showMaterial(t,target);return}
    if(kind==='lantern'){dispose=showLantern(t,target);return}
    if(kind==='abilities'){dispose=showAbilities(t,target);return}
    if(kind==='behavior'){dispose=showBehavior(t,target);return}
    if(kind==='logic'){dispose=showLogic(t,target);return}
    if(kind==='graphics'){dispose=showGraphics(t,target);return}
    if(kind==='hud'){dispose=showHUD(t,target);return}
    if(kind==='controls'){dispose=showControls(t,target);return}
    if(kind==='timeline'){dispose=showTimeline(t,target);return}
    if(kind==='nav'&&t.text!==undefined){dispose=showNavigation(t,target);return}
    if(kind==='motion'){dispose=showMotion(t,target);return}
    if(t.path.endsWith('.tvg')){dispose=showTVG(t,target);return}
    if(act.model(t)){dispose=showModel(t,target);return}
    if(kind==='image'||picture(t)) {
        const img=el('img')
        img.alt=base(t.path);img.draggable=false
        const info=blank('LoaderCircle',kind==='image'?tr('正在读取图像','Loading image'):tr('正在渲染模型','Rendering model'))
        target.append(info)
        img.onload=()=>{
            if(id!==sequence)return
            t.dimensions=img.naturalWidth+' × '+img.naturalHeight
            target.replaceChildren(img);attachImage(target,img,kind==='image'?t.path:t.path+'.png');act.drawInspector()
        }
        img.onerror=()=>{if(id===sequence)target.replaceChildren(blank('Image',tr('无法预览此资源','Preview unavailable'),t.path))}
        img.src=kind==='image'?href:url('thumbnail',t.path,{large:1})
        return
    }
    if(kind==='audio'){dispose=showAudio(t,target,href);return}
    if(kind==='video'){
        const media=el(kind)
        media.src=href;media.controls=true;media.preload='metadata'
        media.onloadedmetadata=()=>{
            t.duration=media.duration.toFixed(2)+' s'
            t.dimensions=media.videoWidth+' × '+media.videoHeight
            act.drawInspector()
        }
        target.append(media)
        return
    }
    if(kind==='font'){
        const font=new FontFace('TenonFont'+id,'url("'+href+'")')
        await font.load()
        if(id!==sequence)return
        document.fonts.add(font)
        const text=el('div','font-test',tr('Tenon 引擎\nAa Bb Cc Dd Ee\n0123456789','Tenon Engine\nAa Bb Cc Dd Ee\n0123456789'))
        text.style.fontFamily=font.family;text.contentEditable='plaintext-only'
        target.append(text);return
    }
    target.append(blank('FileBox',base(t.path),bytes(t.size)+' · '+(names[kind]||tr('二进制资源','Binary asset'))))
}
