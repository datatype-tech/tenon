/** Retain line endings, including an absent newline on the last line. */
export function lines(text){
    return text.match(/[^\n]*\n|[^\n]+$/g)||[]
}

/** Match unique lines in increasing order so a large edit never requires a quadratic table. */
function anchors(a,b,al,ar,bl,br){
    function index(rows,left,right){
        const found=new Map()
        for(let i=left;i<right;i++)found.set(rows[i],found.has(rows[i])?-1:i)
        return found
    }
    const left=index(a,al,ar),right=index(b,bl,br),ends=[]
    for(const [line,i] of left){
        const j=right.get(line)
        if(i<0||!(j>=0))continue
        let lo=0,hi=ends.length
        while(lo<hi){
            const k=(lo+hi)>>1
            if(ends[k].j<j)lo=k+1
            else hi=k
        }
        ends[lo]={i,j,previous:ends[lo-1]}
    }
    const result=[]
    for(let t=ends.at(-1);t;t=t.previous)result.push(t)
    return result.reverse()
}

/** An ambiguous region with no unique anchor remains a single edit for human review. */
export function changes(a,b,side){
    const chunks=[]
    function visit(al,ar,bl,br,depth){
        while(al<ar&&bl<br&&a[al]===b[bl]){al++;bl++}
        while(al<ar&&bl<br&&a[ar-1]===b[br-1]){ar--;br--}
        if(al===ar&&bl===br)return
        const points=al===ar||bl===br||depth>10||ar-al+br-bl>160000?[]:anchors(a,b,al,ar,bl,br)
        if(!points.length){
            chunks.push({from:al,to:ar,text:b.slice(bl,br).join(''),side})
            return
        }
        for(const {i,j} of points){
            visit(al,i,bl,j,depth+1)
            al=i+1;bl=j+1
        }
        visit(al,ar,bl,br,depth+1)
    }
    visit(0,a.length,0,b.length,0)
    return chunks
}

function render(source,from,to,edits){
    const parts=[]
    for(const edit of edits){
        parts.push(source.slice(from,edit.from).join(''),edit.text)
        from=edit.to
    }
    parts.push(source.slice(from,to).join(''))
    return parts.join('')
}

/**
 * Build an explicit three-way merge. Non-overlapping changes apply on both sides.
 * Treat competing insertions at the same boundary as a conflict, even at EOF.
 * @param {string} ancestor Last shared disk text.
 * @param {string} local Editor snapshot.
 * @param {string} remote Fresh disk text.
 * @returns {{parts: Array, conflicts: Array}} Text fragments and unresolved regions.
 */
export function mergeLines(ancestor,local,remote){
    const source=lines(ancestor),parts=[],conflicts=[]
    const edits=[...changes(source,lines(local),0),...changes(source,lines(remote),1)]
    edits.sort((a,b)=>a.from-b.from||a.to-b.to)
    let cursor=0
    for(let i=0;i<edits.length;){
        const start=edits[i].from
        let end=edits[i].to
        const sides=[[],[]]
        do{
            const next=edits[i++]
            sides[next.side].push(next)
            end=Math.max(end,next.to)
        }while(i<edits.length&&(edits[i].from<end||
            start===end&&edits[i].from===start&&edits[i].to===start))
        parts.push(source.slice(cursor,start).join(''))
        const [ours,theirs]=sides.map(items=>render(source,start,end,items))
        if(!sides[0].length||ours===theirs)parts.push(theirs)
        else if(!sides[1].length)parts.push(ours)
        else{
            const conflict={line:start+1,base:source.slice(start,end).join(''),ours,theirs}
            parts.push(conflict)
            conflicts.push(conflict)
        }
        cursor=end
    }
    parts.push(source.slice(cursor).join(''))
    return {parts,conflicts}
}

/** Return null until every overlap has an explicit choice. Empty text is a valid resolution. */
export function assembled(merge){
    if(merge.conflicts.some(c=>typeof c.result!=='string'))return null
    return merge.parts.map(p=>typeof p==='string'?p:p.result).join('')
}
