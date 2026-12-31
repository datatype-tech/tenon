import {controls} from './fields.js';
import {axes} from './axes.js';

export function attach(frame,css,hooks) {
    const doc=frame.contentDocument;
    const $=id=>doc.getElementById(id);
    const model=JSON.parse($('snapshot').textContent);
    const index=new Map(model.entities.map(e=>[e.handle,e]));
    const names=new Map(model.entities.map(e=>[e.name,e]));
    const declarations=model.entities.filter(e=>e.handle<model.declarations);
    const make=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
    const button=(name,action)=>{
        const item=make('button',name);
        item.onclick=action;
        return item;
    };
    doc.head.append(make('style',css));
    const heading=doc.querySelector('aside h2');
    const author=make('div');author.id='author';
    const details=$('details');
    details.after(author);
    const edit=button('编辑',()=>tab(true));
    const inspect=button('检查',()=>tab(false));
    heading.replaceChildren(edit,inspect,$('selection'));
    const handles=axes(doc,model.camera,hooks.preview);
    function tab(writable) {
        handles.visible(writable);
        edit.classList.toggle('on',writable);inspect.classList.toggle('on',!writable);
        author.hidden=!writable;details.hidden=writable;
    }
    tab(true);
    function focus(name) {
        const e=names.get(name);
        if(!e) return;
        doc.dispatchEvent(new CustomEvent('tenon-focus',{detail:e.handle}));
    }
    function choice(id) {
        const selected=index.get(id);
        let e=selected;
        /** glTF primitives are generated during import. Edit the authored
         * model instance that owns the mesh rather than a transient child. */
        while(e && !declarations.includes(e)) e=index.get(e.parent);
        hooks.selected(e?.name);
        handles.reset();
        author.replaceChildren();
        author.scrollTop=0;
        if(!e || e.handle===0) {
            author.append(make('p','从场景树或画面选择一个实体，或用「新建」添加物体。'));
            return;
        }
        if(e!==selected) author.append(make('p','正在编辑模型实例，选中的子网格为 '+selected.name));
        controls(doc,author,e,model,hooks.pending.get(e.name)||{},hooks.change,focus);
        if(!['camera','sun'].includes(e.properties?.type)) handles.bind(author,index.get(e.parent)?.world);
        const actions=make('div');actions.className='commands';
        const hasKids=declarations.some(item=>item.parent===e.handle);
        if(!hasKids && !['camera','sky'].includes(e.properties?.type)) actions.append(button('复制',()=>{
            const name=unique(e.name+'_');
            hooks.act({op:'copy',entity:e.name,name},name);
        }));
        actions.append(button('添加子项',()=>hooks.add(e.name)));
        actions.append(button('删除',()=>{
            if(confirm('从草稿中删除 '+e.name+(hasKids?' 及其子节点':'')+'？'))
                hooks.act({op:'remove',entity:e.name},index.get(e.parent)?.name);
        }));
        author.append(actions);
    }
    function unique(prefix) {
        let n=1;
        while(names.has(prefix+n)) n++;
        return prefix+n;
    }
    doc.addEventListener('tenon-select',event=>choice(event.detail));
    doc.addEventListener('keydown',hooks.key);
    const preferred=hooks.last || model.pick.name;
    const first=names.get(preferred)||declarations.find(e=>e.properties?.type==='camera')||declarations[0];
    focus(first.name);
    return {focus,unique,model,declarations,doc};
}
