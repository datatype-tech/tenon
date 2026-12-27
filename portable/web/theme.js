// An optional project module is appended at export. Game text is always
// assigned as text content, including when used by a custom wrapper.
export function mount(canvas, game) {
    for (const label of document.querySelectorAll('[data-tenon-name]')) label.textContent = game;
    const title = document.title;
    document.title = !title || title==='Tenon' ? game + ' · Tenon' : title.split('{{TENON_TITLE}}').join(game);
    document.dispatchEvent(new CustomEvent('tenon-ready',{detail:{game,canvas}}));
}

// Emitted once after all outstanding compute, display and query work.
export function complete(canvas, result) {
    canvas.dataset.result = result;
    canvas.dataset.state = 'complete';
    const game = document.getElementById('tenon-title').textContent;
    document.dispatchEvent(new CustomEvent('tenon-complete',{detail:{game,canvas,result}}));
}
