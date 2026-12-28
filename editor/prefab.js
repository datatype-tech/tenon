const $=id=>document.getElementById(id);

export async function catalog({tools,last,perform,state}) {
    const modal=$('library'), make=$('lib-create'), spawn=$('lib-spawn');
    const response=await fetch('/library');
    const data=await response.json();
    if(!response.ok) throw new Error(data.error);
    if(data.revision!==state.revision) throw new Error('请重新载入关卡以更新预制体库。');
    const {items,links,problems,owners}=data;
    const {source,key}=make.elements;
    const {instance,parent,prefab}=spawn.elements;
    const versions=Object.fromEntries(items.map(item=>[item.name,item.version]));
    const end=(action,change,name)=>{
        modal.close();
        return perform(action,change,name);
    };
    const options=(el,list,empty,preferred)=>{
        el.replaceChildren();
        for(const v of list) el.append(new Option(v,v,false,v===preferred));
        if(!list.length) el.append(new Option(empty,''));
        el.disabled=!list.length;
    };
    const free=Object.keys(owners).filter(n=>!owners[n]);
    options(parent,free,'','Game');
    options(prefab,items.map(item=>item.name),'请先保存实体树',links.find(l=>l.entity===owners[last])?.prefab);
    options(source,free.filter(n=>n!=='Game'),'当前没有独立实体',last);
    const update=()=>{
        make.querySelector('button').textContent=Object.hasOwn(versions,key.value)?'更新已有预制体':'保存到库';
    };
    source.onchange=()=>{key.value=source.value;update();};
    source.onchange();key.oninput=update;
    prefab.onchange=()=>{
        instance.value=prefab.value?tools.unique(prefab.value+'_'):'';
        prefab.title=items.find(n=>n.name===prefab.value)?.origin||'';
    };
    prefab.onchange();
    for(const form of [make,spawn]) {
        const disabled=form===make?source.disabled:prefab.disabled;
        form.querySelector('button').disabled=form.querySelector('input').disabled=disabled;
    }
    make.onsubmit=e=>{
        e.preventDefault();
        const version=Object.hasOwn(versions,key.value)?versions[key.value]:'';
        if(version && !confirm('用 '+source.value+' 更新 '+key.value+'？旧版本会保留在库中。')) return;
        end('publish',{prefab:key.value,entity:source.value,version});
    };
    spawn.onsubmit=e=>{
        e.preventDefault();
        end('apply',{op:'instantiate',name:instance.value,entity:parent.value,
            prefab:prefab.value,version:versions[prefab.value]},instance.value);
    };
    const groups=$('lib-children');
    groups.replaceChildren();
    for(const item of items.filter(n=>n.children)) {
        const row=document.createElement('div'), description=document.createElement('div');
        const name=document.createElement('strong'), detail=document.createElement('span');
        const update=document.createElement('button');
        const {children,missing,outdated}=item;
        name.textContent=item.name+' · '+children.length+' 个子项';
        detail.textContent=missing.length?'缺失 '+missing.join('、'):outdated.length?
            '可更新 '+outdated.join('、'):children.join('、');
        if(missing.length||outdated.length) row.className='outdated';
        update.textContent='更新子项';
        update.disabled=!!missing.length||!outdated.length;
        update.onclick=()=>{
            if(confirm('将 '+outdated.join('、')+' 的新版本合并到 '+item.name+'？会保留旧版本和局部覆盖。'))
                end('publish',{op:'sync_children',prefab:item.name,version:item.version,versions});
        };
        description.append(name,detail);
        row.append(description,update);groups.append(row);
    }
    $('lib-nested').hidden=!groups.childElementCount;
    const list=$('lib-items');
    list.replaceChildren();
    $('lib-close').onclick=()=>modal.close();
    $('lib-alert').textContent=problems.join(' · ');
    $('lib-count').textContent='当前关卡 · '+links.length+' 个实例';
    $('lib-all').disabled=links.some(l=>l.error)||!links.some(l=>l.latest!==l.version);
    $('lib-all').onclick=()=>end('apply',{op:'sync_all',versions});
    for(const link of links) {
        const {entity,prefab:label,version,latest,error,overrides=[]}=link;
        const row=document.createElement('div'), description=document.createElement('div');
        const title=document.createElement('strong'), detail=document.createElement('span');
        title.textContent=entity+'  /  '+label;
        detail.textContent=error||((version===latest?'已同步':'有更新')+' · '+overrides.length+' 处覆盖');
        detail.title=overrides.join('\n');
        if(error||version!==latest) row.className='outdated';
        description.append(title,detail);row.append(description);
        const action=(text,click,disabled=false)=>{
            const button=document.createElement('button');
            button.type='button';button.textContent=text;
            button.disabled=disabled;button.onclick=click;row.append(button);
        };
        const patch=op=>end('apply',{op,entity,version:latest},entity);
        action('定位',()=>{modal.close();tools.focus(entity);});
        action('同步',()=>patch('sync'),!!error||version===latest);
        action('还原',()=>confirm('还原 '+entity+' 的全部属性和子实体？') && patch('revert'),!latest);
        if(link.nested) action('拆一层',()=>patch('unpack'),!!error);
        action('解除关联',()=>patch('detach'));
        list.append(row);
    }
    if(!links.length) list.textContent='尚无实例。创建实例后，可以在这里查看本地覆盖并同步新版本。';
    modal.showModal();
}
