import {stage} from './stage.js'
import {readEffect} from './fx-data.js'

/** Pass only the draft and camera to the offline worker. Its temporary scene
 * and virtual files cannot overwrite any user project resource. */
export function sampleEffect(data,signal){
    const doc=readEffect(data.text)
    if(!data.camera)return stage({...data,path:'',effect:true},signal)
    const {eye,target}=data.camera
    const floor=(doc.floor??-1e6)<-10000?'':[
        'entity Ground { type=plane; pos=0,'+doc.floor+',0; size=200,1,200;',
        'color=0.073,0.087,0.108; roughness=0.54; metallic=0.14; }'
    ].join(' ')
    const text=[
        'level Preview {',
        'entity Camera { type=camera; pos='+eye+'; target='+target+'; fov=34; bloom=0.18; }',
        'entity Sky { type=sky; zenith=0.015,0.023,0.042; horizon=0.057,0.068,0.094; ground=0.023,0.028,0.046; }',
        'entity Key { type=sun; direction=0.5,-1,0.48; intensity=1.25; color=0.73,0.84,1; angle=5; }',
        floor,'entity Effect { type=effect; src="Draft.tnfx"; }','}'
    ].join('\n')
    return stage({path:'assets/Preview.tnm',text,width:640,time:data.time,
        fxPhoto:data.text,photo:{spp:2,bounces:2}},signal)
}
