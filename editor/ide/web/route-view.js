import {tr,base,blank,debounce,el,on,textOf,toast} from './core.js'
import {replace} from './editor.js'
import {navigationClient,readNavigation} from './route-client.js'

function formatted(mesh,source){
    if(source.includes('\n  "')){
        const body=JSON.stringify(mesh,null,2)+'\n'
        if(new TextEncoder().encode(body).length<=4*1024*1024)return body
    }
    return JSON.stringify(mesh)+'\n'
}

export function showNavigation(tab,root){
    let version=0,writing=false,release,view
    const later=debounce(refresh,270)
    async function refresh(){
        const revision=++version
        release?.();release=null
        const source=textOf(tab)
        root.replaceChildren(blank('LoaderCircle',tr('载入导航网格','Load navmesh')))
        try{
            const mesh=readNavigation(source)
            const {mount}=await import('./nav-panel.js')
            if(revision!==version||source!==textOf(tab))return
            const client=navigationClient(),host=el('div','route-panel')
            root.replaceChildren(host)
            const data={title:base(tab.path),mesh,query:tab.routeSpace===mesh.version?tab.routeQuery||{width:0}:{width:0}}
            if(data.query.disabled)data.query.disabled=data.query.disabled.filter(id=>mesh.links?.[id])
            const runner={
                async postMessage({id,query}){
                    try{
                        const result=await client.request(mesh,query)
                        if(version===revision)runner.onmessage({data:{id,result}})
                    }catch(error){
                        if(version===revision)runner.onmessage({data:{id,error:error.message}})
                    }
                }
            }
            const owner=host.attachShadow({mode:'open'})
            let prior=JSON.stringify([mesh.costs,mesh.links]),original=prior
            function update(next,query){
                if(version!==revision)return
                tab.routeSpace=mesh.version
                tab.routeQuery=structuredClone(query)
                const fingerprint=JSON.stringify([next.costs,next.links])
                if(fingerprint===prior)return
                writing=true
                try {
                    const text=fingerprint===original?source:formatted(next,source)
                    if(new TextEncoder().encode(text).length>4*1024*1024){
                        toast(tr('超过 4 MiB 编辑上限，这次操作未应用','Edit exceeds 4 MiB. Changes were discarded'),'error')
                        later();return
                    }
                    replace(tab,text,'navigation')
                    prior=fingerprint
                }finally{writing=false}
            }
            release=()=>client.close()
            const dispose=mount({root:owner,data,runner,update})
            release=()=>{client.close();dispose()}
        }catch(e){
            if(revision===version)release?.()
            if(revision===version)root.replaceChildren(blank('CircleAlert',tr('无法读取导航数据','Cannot read navigation data'),e.message+tr(' · 在源码中修改后会自动重载',' · Source edits reload automatically')))
        }
    }
    view=tab.navigation={changed(){
        if(writing)return
        version++
        release?.();release=null
        root.replaceChildren(blank('LoaderCircle',tr('正在应用源码修改','Applying source edits')))
        later()
    }}
    refresh()
    return ()=>{
        version++;later.cancel();release?.()
        if(tab.navigation===view)delete tab.navigation
    }
}
on('change',t=>t.navigation?.changed())
