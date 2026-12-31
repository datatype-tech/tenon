/** Compact line symbols in a shared 24-unit view box. */
const paths={
    chip:'M5 5h14v14H5ZM9 9h6v6H9ZM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
    capture:'M4 5h4l2-2h4l2 2h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    pulse:'M2 12h5l3.5-9L15 21l2.5-9H22',
    sliders:'M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9ZM13 14h4v6h-4Z',
    start:'M6 4l13 8-13 8V4Z',
    edit:'M4 20l4.5-1L21 6.5 17.5 3 5 15.5 4 20ZM14 6.5l3.5 3.5M12 20h8',
    globe:'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M2 12h20M12 2C6 8 6 16 12 22M12 2c6 6 6 14 0 20',
    folder:'M3 5h7l2 2h8q1 0 1 1v10q0 2-2 2H4q-2 0-2-2V6q0-1 1-1ZM3 10h18',
    up:'M5 11l7-7 7 7M12 4v16',
    down:'M6 9l6 6 6-6',
    close:'M5 5l14 14M19 5 5 19',
    next:'M3 12h17m-7-7 7 7-7 7',
    editor:'M12 2 2.5 7v10l9.5 5 9.5-5V7ZM12 12 2.5 7M12 12l9.5-5M12 12v10',
    engine:'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM6 9l3 3-3 3m6 0h5',
    bid:'M7 6l-5 6 5 6m10-12 5 6-5 6M14.5 3l-5 18',
    games:'M8 6h8c3 0 4 1 4.7 4.5l1.1 5.4c.5 3.1-2.2 4.2-4 2.5L15 16H9l-2.8 2.4c-1.8 1.7-4.5.6-4-2.5l1.1-5.4C4 7 5 6 8 6ZM6 11h4M8 9v4m7-2h.2m2.6-2h.2',
    done:'M21.5 12a9.5 9.5 0 1 1-9.5-9.5q3 0 5.2 1.5M7.5 11.5l4 4L22 5',
    install:'M12 2v13m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
    error:'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M12 7v6m0 4v.2'
}

export function icon(name){
    const ns='http://www.w3.org/2000/svg'
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path')
    const attrs={viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7',
        'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:name}
    for(const [key,val] of Object.entries(attrs))svg.setAttribute(key,val)
    path.setAttribute('d',paths[name])
    svg.append(path)
    return svg
}
