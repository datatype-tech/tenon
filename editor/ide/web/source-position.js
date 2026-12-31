import {EditorView} from './vendor.js'
import {on,emit} from './core.js'

/** A pixel offset becomes stale after a font, DPI or pane-width change. Keep
 * the first fully visible text row and its small offset from the top instead. */
export function scrolled(tab,pane){
    const {scrollTop,scrollLeft}=pane.scrollDOM
    tab.scroll=scrollTop
    tab.left=scrollLeft
    if(scrollTop<1)delete tab.topLine
    else pane.requestMeasure({
        key:tab,
        read(view){
            const top=scrollTop-view.documentPadding.top
            const first=view.lineBlockAtHeight(Math.max(0,top))
            const block=first.top>=top||first.bottom-top>view.scrollDOM.clientHeight?
                first:view.lineBlockAtHeight(first.bottom+1)
            return {pos:block.from,margin:Math.max(0,block.top-top)}
        },
        write(line,view){
            if(view.dom.isConnected&&view.scrollDOM.scrollTop===scrollTop)tab.topLine=line
        }
    })
    emit('scrolled',tab)
}
export function reposition(tab,pane){
    const line=tab.topLine
    if(line&&Number.isInteger(line.pos)&&line.pos>=0&&line.pos<pane.state.doc.length&&
        Number.isFinite(line.margin)&&line.margin>=0&&line.margin<300){
        pane.dispatch({effects:EditorView.scrollIntoView(line.pos,{y:'start',yMargin:line.margin})})
    }else pane.scrollDOM.scrollTop=tab.scroll||0
    pane.scrollDOM.scrollLeft=tab.left||0
}
on('mapped',({tab,changes})=>{
    const line=tab.topLine
    if(!line)return
    if(line.pos<0||line.pos>changes.length||!Number.isInteger(line.pos))delete tab.topLine
    else line.pos=changes.mapPos(line.pos)
})
