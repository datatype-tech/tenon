import {$} from './text.js'
import {tr} from './device-report.js'

export const digits=n=>String(n).padStart(2,'0')

/** Keep the active title in view as the catalog changes between one and two columns. */
new ResizeObserver(()=>reveal($('list'))).observe($('list'))

/** Keyboard navigation follows the visible grid. The selected row is the only list tab stop. */
export function populate(games,choose){
    const list=$('list')
    list.replaceChildren()
    games.forEach((game,i)=>{
        const row=document.createElement('button'),image=document.createElement('img')
        const label=document.createElement('span'),category=document.createElement('small')
        row.dataset.index=digits(i+1)
        row.dataset.game=game.project
        row.setAttribute('aria-controls','focus')
        image.alt=''
        image.src='cover-'+game.project+'.png'
        label.textContent=tr(game.title,game.name)
        category.textContent=tr(game.genre,game.category)
        label.append(category)
        row.append(image,label)
        row.onclick=()=>choose(game,true)
        row.onkeydown=e=>{
            if(e.altKey||e.metaKey||e.ctrlKey)return
            const columns=getComputedStyle(list).gridTemplateColumns.split(' ').length
            const step={ArrowUp:i-columns,ArrowDown:i+columns,ArrowLeft:i-1,ArrowRight:i+1,
                Home:0,End:games.length-1}[e.key]
            if(step===undefined)return
            e.preventDefault()
            const next=(step+games.length)%games.length
            choose(games[next])
            list.children[next].focus()
        }
        list.append(row)
    })
}

/** Keep the cover and launch actions still when selecting a row near the end of the catalog. */
export function highlight(index){
    const list=$('list')
    for(const [i,row] of Array.from(list.children).entries()){
        row.tabIndex=i===index?0:-1
        row.setAttribute('aria-pressed',String(i===index))
    }
    reveal(list)
}

function reveal(list){
    if(list.scrollHeight>list.clientHeight&&list.clientHeight>0)
        list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
}
