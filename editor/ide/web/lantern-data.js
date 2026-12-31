import {tr} from './project-language.js'
import {checkedJSON} from './json-data.js'

export const path='assets/tenon.lantern.json'
export const original=()=>({version:1,route:[2,6,3,7,5,1,4],jumps:[false,true,false,true,false,true,true]})

/** Match the native crossing loader, including the size bound and strict version. */
export function decodeCourse(source){
    const fail=()=>{throw Error(tr('需要版本 1、七个不同的灯位（1 至 7）及七个跳跃开关','Use version 1, seven unique docks (1 to 7) and seven jump flags'))}
    if(source.length>4096||new TextEncoder().encode(source).length>4096)fail()
    const data=checkedJSON(source,tr('港灯路线','Night Quay'))
    if(!data||Object.keys(data).length!==3||data.version!==1)fail()
    const {route,jumps}=data
    if(!Array.isArray(route)||route.length!==7||new Set(route).size!==7||
        route.some(n=>!Number.isInteger(n)||n<1||n>7))fail()
    if(!Array.isArray(jumps)||jumps.length!==7||jumps.some(n=>typeof n!=='boolean'))fail()
    return data
}

export function encodeCourse(data){
    return '{\n  "version": 1,\n  "route": ['+data.route.join(', ')+'],\n  "jumps": ['+data.jumps.join(', ')+']\n}\n'
}

/** Move a beacon with its height. An edit can never leave two lamps on the same dock. */
export function swap(data,from,to){
    for(const list of [data.route,data.jumps]){
        const old=list[from]
        list[from]=list[to]
        list[to]=old
    }
}
