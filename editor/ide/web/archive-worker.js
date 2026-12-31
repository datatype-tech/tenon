import {tr} from './project-language.js'
import {unpack} from './archive.js'
onmessage=({data})=>{
    try{
        const entries=unpack(data)
        postMessage({entries},[...new Set(entries.filter(f=>f.data).map(f=>f.data.buffer))])
    }catch(e){postMessage({error:e.message||tr('无法读取 ZIP','Cannot read ZIP')})}
}
