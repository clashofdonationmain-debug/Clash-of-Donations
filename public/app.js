const nav=document.getElementById('mainNav');
const toggle=document.getElementById('menuToggle');
toggle?.addEventListener('click',()=>{const open=nav.classList.toggle('open');toggle.setAttribute('aria-expanded',String(open));});
nav?.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>nav.classList.remove('open')));
const statusEl=document.getElementById('dataStatus');
const refresh=document.getElementById('refreshBtn');
async function loadClans(){
  statusEl.textContent='Checking the COD data endpoint…';
  try{
    const response=await fetch('/api/clans',{headers:{'Accept':'application/json'}});
    if(!response.ok) throw new Error(`API unavailable (${response.status})`);
    const payload=await response.json();
    if(!Array.isArray(payload.clans)||payload.clans.length===0){
      statusEl.textContent='No verified clan records yet. Connect the official API and approve clans to begin collection.';
      return;
    }
    const q=document.getElementById('clanSearch').value.trim().toLowerCase();
    const sort=document.getElementById('sortBy').value;
    const rows=payload.clans.filter(c=>`${c.name||''} ${c.tag||''}`.toLowerCase().includes(q));
    rows.sort((a,b)=>sort==='name'?String(a.name).localeCompare(String(b.name)):Number(b[sort]||0)-Number(a[sort]||0));
    document.getElementById('clanRows').innerHTML=rows.map((c,i)=>`<tr><td>${i+1}</td><td><strong>${escapeHtml(c.name||'—')}</strong><br><small>${escapeHtml(c.tag||'')}</small></td><td>${escapeHtml(c.leader||'—')}</td><td>${format(c.donated)}</td><td>${format(c.received)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No matching clans.</td></tr>';
    statusEl.textContent=`Showing ${rows.length} verified records. Last checked: ${new Date().toLocaleTimeString()}`;
  }catch(e){statusEl.textContent='Live API is not configured yet. No demo values are being shown.';}
}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function format(v){return Number.isFinite(Number(v))?Number(v).toLocaleString():'—';}
refresh?.addEventListener('click',loadClans);
document.getElementById('clanSearch')?.addEventListener('input',loadClans);
document.getElementById('sortBy')?.addEventListener('change',loadClans);
loadClans();
