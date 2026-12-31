import {api,lang,t} from './text.js'
import {icon} from './icons.js'

let preferred

/** Keep the most recently selected game when the user changes the language. */
export function quickPlay(play,games,action){
    if(!games?.length)return
    play.hidden=false
    const heading=document.createElement('label')
    heading.textContent=t('games')
    heading.htmlFor='sample'
    const select=document.createElement('select')
    select.id='sample'
    for(const game of games)select.add(new Option(lang()==='zh'?game.title:game.name,game.project))
    if(games.some(game=>game.project===preferred))select.value=preferred
    const note=document.createElement('small')
    note.id='sample-help'
    select.setAttribute('aria-describedby',note.id)
    select.onchange=()=>{
        preferred=select.value
        const game=games[select.selectedIndex]
        note.textContent=lang()==='zh'?game.controls:game.keys
    }
    select.onchange()
    play.append(heading,select)
    const now=action('play',()=>api(select.value,{language:lang()}),false,play)
    now.prepend(icon('start'))
    const library=action('library',()=>api('library',{language:lang(),game:select.value}),false,play)
    library.prepend(icon('games'))
    play.append(note)
}
