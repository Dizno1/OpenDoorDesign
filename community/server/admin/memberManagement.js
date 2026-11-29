'use strict';
const form=document.getElementById('member-management');
if(form){
 const boxes=Array.from(form.querySelectorAll('input[type=checkbox][name=ids]'));
 const status=document.getElementById('selection-status');
 const announce=()=>{if(status)status.textContent=boxes.filter(b=>b.checked).length+' selected';};
 const search=document.getElementById('member-search');
 if(search)search.addEventListener('input',()=>{for(const b of boxes){const row=b.closest('p');row.hidden=!row.textContent.toLowerCase().includes(search.value.toLowerCase());if(row.hidden)b.checked=false;}announce();});
 document.getElementById('select-all')?.addEventListener('click',()=>{for(const b of boxes)if(!b.closest('p').hidden)b.checked=true;announce();});
 document.getElementById('clear-all')?.addEventListener('click',()=>{for(const b of boxes)b.checked=false;announce();});
 form.addEventListener('change',announce);
}
