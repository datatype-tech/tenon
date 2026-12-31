import {tr} from './project-language.js'
export function checkedJSON(text,title){
    if(new TextEncoder().encode(text).length>1048576)throw Error(title+tr('不得超过 1 MiB',' must fit in 1 MiB'))
    const raw=JSON.parse(text),stack=[]
    /** JSON.parse keeps the last duplicate key. Block graphical edits instead
     * of silently discarding the earlier fields on the next save. */
    for(const match of text.matchAll(/\{|\}|("(?:\\.|[^"\\])*")(\s*:)?/g)){
        if(match[0]==='{')stack.push(new Set())
        else if(match[0]==='}')stack.pop()
        else if(match[2]){
            const key=JSON.parse(match[1]),fields=stack.at(-1)
            if(fields.has(key))throw Object.assign(Error(title+tr('字段重复 · ','Duplicate field · ')+key),{offset:match.index})
            fields.add(key)
        }
    }
    return raw
}
