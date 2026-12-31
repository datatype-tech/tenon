import {tr} from './project-language.js'
import {audioTracks,tracks} from './timeline-format.js'
import {hz,limit} from './audio-data.js'

/** Inspect one file at a time. Each path is measured once even when several buses share it.
 * @param doc A structurally valid version 1 film.
 * @param measure Resolves a relative path to its decoded length in seconds.
 * @return The first invalid clip and its track index, or null when all clips fit.
 */
export async function audioIssue(doc,measure){
    const sizes=new Map()
    let dialogue=0
    for(const kind of audioTracks){
        const rows=doc[kind]||[]
        for(const [index,row] of rows.entries()){
            const [start,path]=row
            const problem=reason=>({kind,index,path,message:tracks[kind][0]+tr(' · 第 ',' · Line ')+(index+1)+tr(' 段 · ',' clips · ')+path+' · '+reason})
            if(!sizes.has(path)){
                try{sizes.set(path,Math.round((await measure(path))*hz))}
                catch(error){
                    if(error.name==='AbortError')throw error
                    return problem(error.message)
                }
            }
            const samples=sizes.get(path)
            if(!Number.isSafeInteger(samples)||samples<=0)return problem(tr('无法确定音频时长','Audio duration unavailable'))
            if(kind==='speech'){
                dialogue+=samples
                if(dialogue>limit)return problem(tr('对白总时长超过 300 秒','Total dialogue exceeds 300 seconds'))
                const end=start+samples/hz
                if(end>doc.duration+1e-9)return problem(tr('语音超出影片结尾，请缩短片段或延长影片','Speech exceeds the end. Shorten the clip or extend the movie.'))
                if(end>rows[index+1]?.[0]+1e-9)return problem(tr('与下一段语音重叠，请移动下一段或剪短音频','Speech overlaps. Move the next clip or trim this one.'))
            }else if(Math.round(row[3]*hz)>=samples){
                return problem(tr('源偏移超出音频时长，请减小偏移','Source offset exceeds audio duration. Reduce the offset.'))
            }
        }
    }
    return null
}
