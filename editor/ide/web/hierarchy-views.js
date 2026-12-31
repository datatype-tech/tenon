import {tr} from './project-language.js'
/** Select one hierarchy adapter for the heading, search state and rows. */
import {landTab,landTree,landHeader} from './land-fields.js'
import {physicsTab,physicsTree,physicsHeader} from './physics-fields.js'
import {fxTab,fxTree,fxHeader} from './fx-tree.js'
import {matchTab,matchTree,matchHeader} from './match-tree.js'
import {rigTab,rigTree,rigHeader} from './rig-tree.js'
import {liveTree,liveTitle,inspecting} from './live-tree.js'

export function hierarchyView(side){
    if(side!=='hierarchy')return
    if(inspecting())return {key:'live',hint:tr('筛选本页实体','Filter entities on this page'),tree:liveTree,header:liveTitle}
    if(landTab())return {key:'land',title:tr('地形图层','Terrain layers'),hint:tr('筛选路径和散布层','Filter paths and scatter layers'),tree:landTree,header:landHeader}
    if(physicsTab())return {key:'physics',title:tr('物理层级','Physics hierarchy'),hint:tr('筛选刚体与关节','Filter bodies and joints'),tree:physicsTree,header:physicsHeader}
    if(fxTab())return {key:'fx',title:tr('发射器','Emitters'),hint:tr('筛选发射器','Filter emitters'),tree:fxTree,header:fxHeader}
    if(matchTab())return {key:'match',title:tr('动作数据库','Motion database'),hint:tr('筛选动作或关节','Filter motions or joints'),tree:matchTree,header:matchHeader}
    if(rigTab())return {key:'rig',title:tr('骨架层级','Rig hierarchy'),hint:tr('筛选骨骼','Filter bones'),tree:rigTree,header:rigHeader}
}
