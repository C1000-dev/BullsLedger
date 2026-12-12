(function () {
  'use strict';
  var BL_SHARE_POLL = 8000;
  var shareToken = new URLSearchParams(location.search).get('share');
  var shareCache = [];
  var publicShare = null;
  var socialTimer = null;
  var syncTimer = null;
  var shareReplyParentId = null;
  var shareTab = 'own';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'})[c];
    });
  }
  function appBridge() { return window.BullsLedgerApp || {}; }
  function money(n) {
    n = Number(n) || 0;
    return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
  }
  function client() { var a=appBridge(); return typeof a.getClient==='function' ? a.getClient() : (window.sbClient || null); }
  function user() { var a=appBridge(); return typeof a.getUser==='function' ? a.getUser() : (window.authUser || null); }
  function workspaces() { var a=appBridge(); var list=typeof a.getWorkspaces==='function' ? a.getWorkspaces() : window.workspaceRecords; return Array.isArray(list) ? list : []; }
  function activeId() { var a=appBridge(); return typeof a.getActiveWorkspaceId==='function' ? a.getActiveWorkspaceId() : window.activeWorkspaceId; }
  function activeData(w) {
    var a=appBridge();
    if (w && typeof a.getWorkspaceSnapshot==='function') return a.getWorkspaceSnapshot(w.id) || {};
    if (w && w.id === activeId() && typeof window.workspaceDataFromGlobals === 'function') return window.workspaceDataFromGlobals();
    return (w && w.data) || {};
  }
  function snapshotFor(w) {
    var a=appBridge();
    if(typeof a.saveWorkspaceIndex==='function')a.saveWorkspaceIndex();
    else if (typeof window.saveWorkspaceIndex === 'function') window.saveWorkspaceIndex();
    return activeData(w);
  }
  function shareUrl(token) { return location.origin + '/home?share=' + encodeURIComponent(token); }
  function randomToken() {
    var alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789', out='';
    if(window.crypto&&crypto.getRandomValues){var bytes=new Uint8Array(10);crypto.getRandomValues(bytes);for(var i=0;i<10;i++)out+=alphabet[bytes[i]%alphabet.length];}
    else for(var j=0;j<10;j++)out+=alphabet[Math.floor(Math.random()*alphabet.length)];
    return out;
  }
  function joinedKey() { return 'bl_shared_journals_' + (user() ? user().id : 'guest'); }
  function joinedJournals() { try { return JSON.parse(localStorage.getItem(joinedKey()) || '[]') || []; } catch (e) { return []; } }
  function saveJoined(list) { try { localStorage.setItem(joinedKey(), JSON.stringify(list)); } catch (e) {} }
  function toast(message) { if (typeof window.toast === 'function') window.toast(message); else alert(message); }

  function addStyles() {
    var style = document.createElement('style');
    style.textContent = '.share-shell{width:min(980px,100%);margin:0 auto}.share-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:16px}.share-sub{color:var(--tq);font-size:12px;margin-top:3px}.share-tabs{display:flex;gap:6px;border-bottom:1px solid var(--b1);margin-bottom:14px}.share-tab{border:0;background:transparent;color:var(--tq);padding:9px 11px;font:inherit;font-size:12px;cursor:pointer;border-bottom:2px solid transparent}.share-tab.active{color:var(--ts);border-bottom-color:var(--greend)}.share-create{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:14px}.share-list{display:grid;gap:10px}.share-row{border:1px solid var(--b1);background:var(--s1);border-radius:10px;padding:13px}.share-row-top{display:flex;justify-content:space-between;gap:10px}.share-row-title{font-weight:600;color:var(--tp)}.share-row-meta{font-size:11px;color:var(--tq);margin-top:4px}.share-row-link{display:block;color:var(--greend);font-size:11px;word-break:break-all;margin-top:9px}.share-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:1.5px;color:var(--ts);font-size:13px;margin-top:9px}.share-row-actions{display:flex;gap:6px;justify-content:flex-end;margin-top:10px}.share-muted{color:var(--tq);font-size:12px}.share-public{min-height:100vh;background:var(--bg,#090a0b);color:var(--tp,#f4f5f7);padding:32px 18px 70px}.share-public-inner{width:min(1000px,100%);margin:0 auto}.share-public-header{display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:1px solid var(--b1,#24272a);padding-bottom:18px;margin-bottom:22px}.share-brand{font-size:18px;font-weight:700;letter-spacing:-.4px}.share-brand span{color:#4ade80}.share-public-title{font-size:26px;margin:0}.share-public-sub{color:#969da7;margin:6px 0 0;font-size:13px}.share-stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}.share-stat{border:1px solid var(--b1,#24272a);background:#101214;border-radius:10px;padding:13px}.share-stat-label{color:#969da7;font-size:11px}.share-stat-value{font-size:20px;font-weight:650;margin-top:6px}.share-section{border:1px solid var(--b1,#24272a);background:#101214;border-radius:10px;margin-top:14px;overflow:hidden}.share-section h2{font-size:14px;margin:0;padding:14px 16px;border-bottom:1px solid var(--b1,#24272a)}.share-table{width:100%;border-collapse:collapse;font-size:12px}.share-table th,.share-table td{text-align:left;padding:11px 14px;border-bottom:1px solid #202326}.share-table th{color:#969da7;font-weight:500}.share-positive{color:#4ade80}.share-negative{color:#f87171}.share-social{padding:14px 16px}.share-rating{display:flex;align-items:center;gap:4px;margin-bottom:12px}.share-star{border:0;background:transparent;color:#626973;font-size:22px;cursor:pointer;padding:1px}.share-star.on{color:#fbbf24}.share-comment{border-top:1px solid #202326;padding:12px 0}.share-comment-meta{font-size:11px;color:#969da7}.share-comment-body{font-size:13px;margin:5px 0;white-space:pre-wrap}.share-comment-actions{display:flex;gap:8px}.share-small-btn{border:1px solid #30343a;background:transparent;color:#b9c0ca;border-radius:5px;padding:4px 8px;font-size:11px;cursor:pointer}.share-comment-form{display:grid;gap:8px;margin-top:12px}.share-comment-form textarea{min-height:70px;resize:vertical}.share-empty{padding:24px;text-align:center;color:#969da7}.share-note{color:var(--tq);font-size:11px;margin-top:10px}.share-reset-modal{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:rgba(0,0,0,.72);padding:18px}.share-reset-card{width:min(440px,100%);background:var(--s1,#151719);border:1px solid rgba(248,113,113,.35);border-radius:10px;padding:20px}.share-reset-card h2{margin:0 0 8px;color:var(--redd,#f87171);font-size:17px}.share-reset-card p{color:var(--tq);font-size:12px;line-height:1.5}.share-reset-card label{display:flex;gap:8px;align-items:flex-start;color:var(--ts);font-size:12px;margin:16px 0}.share-reset-actions{display:flex;justify-content:flex-end;gap:7px}.bl-share-mode>body{}body.bl-share-mode> :not(#bl-share-public){display:none!important}@media(max-width:720px){.share-create{grid-template-columns:1fr}.share-stat-grid{grid-template-columns:repeat(2,1fr)}.share-public{padding:20px 12px 50px}.share-public-header{align-items:flex-start;flex-direction:column}.share-table{font-size:11px}.share-table th:nth-child(4),.share-table td:nth-child(4){display:none}}';
    document.head.appendChild(style);
  }

  function addOwnerUI() {
    if(window.PAGE_TITLES)window.PAGE_TITLES.shares='Shares';
    var workspaceNav = document.getElementById('nav-workspaces');
    if (workspaceNav && !document.getElementById('nav-shares')) {
      var nav = document.createElement('button');
      nav.className = 'nav-btn workspace-nav-btn'; nav.id = 'nav-shares'; nav.dataset.page = 'shares'; nav.type = 'button';
      nav.innerHTML = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 13.5 6.6 4M8.7 10.5l6.6-4"/></svg> Shares';
      workspaceNav.parentNode.insertBefore(nav, workspaceNav.nextSibling);
      nav.addEventListener('click', function(){ if (typeof window.showPage === 'function') window.showPage('shares'); var title=document.getElementById('topbar-title'); if(title)title.textContent='Shares'; renderShares(); });
    }
    var sharesNav=document.getElementById('nav-shares');
    if(sharesNav&&!sharesNav.dataset.blSharesBound){sharesNav.dataset.blSharesBound='1';sharesNav.addEventListener('click',function(){var title=document.getElementById('topbar-title');if(title)title.textContent='Shares';renderShares();});}
    var mobGrid=document.querySelector('.mob-drawer-grid');
    if(mobGrid&&!mobGrid.querySelector('[data-mob-page="shares"]')){
      var mob=document.createElement('button'); mob.className='mob-drawer-item'; mob.dataset.mobPage='shares'; mob.type='button';
      mob.innerHTML='<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 13.5 6.6 4M8.7 10.5l6.6-4"/></svg> Shares';
      mobGrid.appendChild(mob); mob.addEventListener('click',function(){if(typeof window.showPage==='function')window.showPage('shares');var title=document.getElementById('topbar-title');if(title)title.textContent='Shares';renderShares();var d=document.getElementById('mob-drawer');if(d)d.classList.remove('open');});
    }
    var sharesMob=document.querySelector('[data-mob-page="shares"]');
    if(sharesMob&&!sharesMob.dataset.blSharesBound){sharesMob.dataset.blSharesBound='1';sharesMob.addEventListener('click',function(){var title=document.getElementById('topbar-title');if(title)title.textContent='Shares';renderShares();});}
    if (!document.getElementById('page-shares')) {
      var ref = document.getElementById('page-workspaces') || document.querySelector('[id^="page-"]');
      if (!ref) return;
      var page = document.createElement('div'); page.id='page-shares'; page.className='pc fade-in hidden';
      page.innerHTML = '<div class="share-shell"><div class="share-head"><div><div class="workspace-title">Shares</div><div class="share-sub">Share a read-only view of one workspace. Your private journal stays yours.</div></div><button class="btn btn-primary" id="share-refresh" type="button">Refresh</button></div><div id="share-owner-content"></div></div>';
      ref.parentNode.insertBefore(page, ref.nextSibling);
      document.getElementById('share-refresh').addEventListener('click', renderShares);
    }
  }

  function renderShares() {
    var box=document.getElementById('share-owner-content'); if(!box)return;
    var tabs='<div class="share-tabs"><button class="share-tab '+(shareTab==='own'?'active':'')+'" data-share-tab="own" type="button">Share your journal</button><button class="share-tab '+(shareTab==='view'?'active':'')+'" data-share-tab="view" type="button">View shared journals</button></div>';
    if(shareTab==='view'){renderViewTab(box,tabs);return;}
    if(!user()){box.innerHTML=tabs+'<div class="workspace-empty"><div style="font-size:15px;color:var(--ts);margin-bottom:6px">Sign in to share your journal</div><div>Your shared journals stay connected to your account. You can still view someone else’s journal with a code.</div></div>';wireShareTabs(box);return;}
    var ws=workspaces();
    var options=ws.map(function(w){return '<option value="'+esc(w.id)+'" '+(w.id===activeId()?'selected':'')+'>'+esc(w.name||'Workspace')+'</option>';}).join('');
    box.innerHTML=tabs+'<div class="share-create"><select id="share-workspace-select">'+options+'</select><input id="share-title-input" maxlength="80" placeholder="Share title (optional)"><button class="btn btn-primary" id="share-create-btn" type="button">Share workspace</button></div><div class="share-note">Choose a workspace to create a read-only journal share. You will receive a 10-digit code and a link.</div><div id="share-list" class="share-list" style="margin-top:14px"><div class="share-empty">Loading shares…</div></div>';
    wireShareTabs(box);
    document.getElementById('share-create-btn').addEventListener('click', createShare);
    loadShares();
  }
  function wireShareTabs(box){box.querySelectorAll('[data-share-tab]').forEach(function(b){b.addEventListener('click',function(){shareTab=b.dataset.shareTab;renderShares();});});}
  function renderViewTab(box,tabs){
    var joined=joinedJournals();
    box.innerHTML=tabs+'<div class="share-create"><input id="share-join-code" inputmode="numeric" maxlength="10" placeholder="Enter 10-digit share code"><button class="btn btn-primary" id="share-join-btn" type="button">Add shared journal</button></div><div class="share-note">Enter a code someone shared with you. Shared journals remain read-only and can be removed from your list at any time.</div><div id="joined-share-list" class="share-list" style="margin-top:14px"></div>';
    wireShareTabs(box);
    var list=document.getElementById('joined-share-list');
    list.innerHTML=joined.length?joined.map(function(s){return '<div class="share-row"><div class="share-row-top"><div><div class="share-row-title">'+esc(s.title||'Shared journal')+'</div><div class="share-row-meta">Added '+new Date(s.added_at||Date.now()).toLocaleDateString()+'</div></div><div class="share-row-actions"><button class="share-small-btn" data-joined-open="'+esc(s.token)+'">Open</button><button class="share-small-btn" data-joined-remove="'+esc(s.token)+'">Remove</button></div></div><div class="share-code">Code: '+esc(s.token)+'</div></div>';}).join(''):'<div class="share-empty">No shared journals saved yet.</div>';
    document.getElementById('share-join-btn').addEventListener('click',joinShareCode);
    list.querySelectorAll('[data-joined-open]').forEach(function(b){b.addEventListener('click',function(){location.href=shareUrl(b.dataset.joinedOpen);});});
    list.querySelectorAll('[data-joined-remove]').forEach(function(b){b.addEventListener('click',function(){saveJoined(joined.filter(function(s){return s.token!==b.dataset.joinedRemove;}));renderShares();});});
  }
  function joinShareCode(){
    var code=(document.getElementById('share-join-code').value||'').replace(/\D/g,'');
    if(!/^\d{10}$/.test(code)){toast('Enter the 10-digit share code');return;}
    var c=client(), btn=document.getElementById('share-join-btn'); if(!c)return; btn.disabled=true;
    c.rpc('get_public_journal_share',{p_token:code}).then(function(r){btn.disabled=false;if(r.error||!r.data){toast('That share code is invalid or has been revoked');return;}var list=joinedJournals().filter(function(s){return s.token!==code;});list.unshift({token:code,title:r.data.title||'Shared journal',added_at:new Date().toISOString()});saveJoined(list);renderShares();toast('Shared journal added');});
  }
  function loadShares(){
    var c=client(), list=document.getElementById('share-list'); if(!c||!user()||!list)return;
    c.from('journal_shares').select('id,token,workspace_id,title,created_at,updated_at,revoked_at').eq('owner_id',user().id).order('created_at',{ascending:false}).then(function(r){
      if(r.error){list.innerHTML='<div class="share-empty">Sharing is not enabled yet. Run share-feature.sql in Supabase.</div>';return;}
      shareCache=r.data||[]; if(!shareCache.length){list.innerHTML='<div class="share-empty">No shares yet. Create one when you are ready to show a workspace.</div>';return;}
      list.innerHTML=shareCache.map(function(s){var w=workspaces().filter(function(x){return x.id===s.workspace_id;})[0];var revoked=!!s.revoked_at;return '<div class="share-row"><div class="share-row-top"><div><div class="share-row-title">'+esc(s.title||'Shared journal')+'</div><div class="share-row-meta">'+esc(w?w.name:'Workspace')+' · '+(revoked?'Revoked':'Active')+'</div></div><div class="share-row-meta">'+new Date(s.updated_at||s.created_at).toLocaleDateString()+'</div></div>'+(revoked?'':'<div class="share-code">Code: '+esc(s.token)+'</div><a class="share-row-link" target="_blank" rel="noopener" href="'+esc(shareUrl(s.token))+'">'+esc(shareUrl(s.token))+'</a><div class="share-row-actions"><button class="share-small-btn" data-share-copy="'+esc(s.token)+'">Copy link</button><button class="share-small-btn" data-share-revoke="'+esc(s.id)+'">Revoke</button></div>')+'</div>';}).join('');
      list.querySelectorAll('[data-share-copy]').forEach(function(b){b.addEventListener('click',function(){var u=shareUrl(b.dataset.shareCopy);navigator.clipboard?navigator.clipboard.writeText(u).then(function(){toast('Share link copied');}):prompt('Copy this link',u);});});
      list.querySelectorAll('[data-share-revoke]').forEach(function(b){b.addEventListener('click',function(){if(!confirm('Revoke this share link?'))return;c.from('journal_shares').update({revoked_at:new Date().toISOString()}).eq('id',b.dataset.shareRevoke).eq('owner_id',user().id).then(function(){renderShares();toast('Share link revoked');});});});
    });
  }
  function createShare(){
    var c=client(), sel=document.getElementById('share-workspace-select'), title=document.getElementById('share-title-input'); if(!c||!user()||!sel)return;
    var w=workspaces().filter(function(x){return x.id===sel.value;})[0]; if(!w){toast('Create a workspace first');return;}
    var label=(title.value||w.name||'Shared journal').trim(), b=document.getElementById('share-create-btn'); b.disabled=true;
    createShareAttempt(c,w,label,b,0);
  }
  function createShareAttempt(c,w,label,button,attempt){
    var token=randomToken();
    c.from('journal_shares').insert({owner_id:user().id,workspace_id:w.id,token:token,title:label,snapshot:snapshotFor(w)}).select('token').single().then(function(r){
      if(r.error&&r.error.code==='23505'&&attempt<10){createShareAttempt(c,w,label,button,attempt+1);return;}
      button.disabled=false;
      if(r.error){toast(r.error.message||'Could not create share');return;}
      renderShares();toast('Share created with code '+token);
    });
  }

  function installResetGuard(){
    var old=document.getElementById('reset-btn'); if(!old||old.dataset.blResetGuard)return;
    var btn=old.cloneNode(true); btn.dataset.blResetGuard='1'; old.parentNode.replaceChild(btn,old); btn.addEventListener('click',openResetGuard);
  }
  function openResetGuard(){
    var existing=document.getElementById('share-reset-modal'); if(existing){existing.remove();}
    var modal=document.createElement('div'); modal.id='share-reset-modal'; modal.className='share-reset-modal';
    modal.innerHTML='<div class="share-reset-card" role="dialog" aria-modal="true"><h2>Reset all data</h2><p>This permanently deletes your trades, notes, psychology logs, settings, workspaces, and cloud journal data. There is no undo or recovery.</p><label><input id="share-reset-confirm" type="checkbox"> I understand that everything will be permanently deleted.</label><div class="share-reset-actions"><button class="btn btn-ghost" id="share-reset-cancel" type="button">Cancel</button><button class="btn btn-danger" id="share-reset-submit" type="button" disabled>Wait 15 seconds</button></div></div>';
    document.body.appendChild(modal);
    var check=modal.querySelector('#share-reset-confirm'), submit=modal.querySelector('#share-reset-submit'), remaining=15;
    var tick=setInterval(function(){remaining--;submit.textContent=remaining>0?'Wait '+remaining+' seconds':'Reset everything';if(remaining<=0){clearInterval(tick);submit.disabled=!check.checked;}},1000);
    check.addEventListener('change',function(){if(remaining<=0)submit.disabled=!check.checked;});
    modal.querySelector('#share-reset-cancel').addEventListener('click',function(){clearInterval(tick);modal.remove();});
    submit.addEventListener('click',function(){if(submit.disabled)return;clearInterval(tick);var u=user(),c=client(),a=appBridge();if(typeof a.resetAll==='function')a.resetAll();else if(typeof window.resetAll==='function')window.resetAll();try{localStorage.removeItem(joinedKey());}catch(e){}if(c&&u)c.from('journal_shares').update({revoked_at:new Date().toISOString()}).eq('owner_id',u.id).is('revoked_at',null);modal.remove();toast('Everything was reset');});
  }

  function statData(snapshot){var ts=Array.isArray(snapshot.trades)?snapshot.trades:[], pnl=ts.reduce(function(a,t){return a+(Number(t.pnl)||0);},0), wins=ts.filter(function(t){return t.result==='Win';}).length;return{trades:ts,pnl:pnl,win:ts.length?Math.round(wins/ts.length*100):0,wins:wins};}
  function publicMarkup(data,social){
    var snap=data.snapshot||{}, st=statData(snap), ts=st.trades.slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''));}).slice(0,20);
    var rows=ts.length?ts.map(function(t){var pnl=Number(t.pnl)||0;return '<tr><td>'+esc(t.date||'—')+'</td><td>'+esc(t.symbol||t.ticker||'—')+'</td><td>'+esc(t.side||'—')+'</td><td class="'+(pnl>=0?'share-positive':'share-negative')+'">'+esc(money(pnl))+'</td><td>'+esc(t.result||'—')+'</td></tr>';}).join(''):'<tr><td colspan="5" class="share-empty">No trades shared yet.</td></tr>';
    var rating=(social&&social.rating)||{average:0,count:0,mine:null};
    var stars=[1,2,3,4,5].map(function(i){return '<button class="share-star '+(rating.mine&&i<=rating.mine?'on':'')+'" data-share-rate="'+i+'" type="button" aria-label="Rate '+i+' stars">★</button>';}).join('');
    var comments=(social&&social.comments)||[];
    var commentsHtml=comments.length?comments.map(function(c){return '<div class="share-comment"><div class="share-comment-meta">'+esc(c.display_name)+' · '+new Date(c.created_at).toLocaleString()+'</div><div class="share-comment-body">'+esc(c.body)+'</div><div class="share-comment-actions"><button class="share-small-btn" data-share-like="'+esc(c.id)+'">♥ '+Number(c.likes||0)+'</button><button class="share-small-btn" data-share-reply="'+esc(c.id)+'">Reply</button></div></div>';}).join(''):'<div class="share-muted">No comments yet.</div>';
    var signed=!!user();
    return '<div class="share-public"><div class="share-public-inner"><div class="share-public-header"><div><div class="share-brand"><span>●</span> BullsLedger</div><div class="share-public-sub">Read-only workspace share · updates automatically</div></div><a class="share-small-btn" href="/home">Open journal</a></div><h1 class="share-public-title">'+esc(data.title||'Shared journal')+'</h1><p class="share-public-sub">Last updated '+new Date(data.updated_at||Date.now()).toLocaleString()+'</p><div class="share-stat-grid"><div class="share-stat"><div class="share-stat-label">Total P&amp;L</div><div class="share-stat-value '+(st.pnl>=0?'share-positive':'share-negative')+'">'+esc(money(st.pnl))+'</div></div><div class="share-stat"><div class="share-stat-label">Win rate</div><div class="share-stat-value">'+st.win+'%</div></div><div class="share-stat"><div class="share-stat-label">Trades</div><div class="share-stat-value">'+st.trades.length+'</div></div><div class="share-stat"><div class="share-stat-label">Wins</div><div class="share-stat-value share-positive">'+st.wins+'</div></div></div><section class="share-section"><h2>Recent trades</h2><table class="share-table"><thead><tr><th>Date</th><th>Symbol</th><th>Side</th><th>P&amp;L</th><th>Result</th></tr></thead><tbody>'+rows+'</tbody></table></section><section class="share-section"><h2>Community feedback</h2><div class="share-social"><div class="share-rating"><span class="share-muted">'+(Number(rating.average)||0).toFixed(1)+' / 5 · '+Number(rating.count||0)+' ratings</span>'+stars+'</div><div id="share-comments">'+commentsHtml+'</div>'+(signed?'<div class="share-comment-form"><textarea id="share-comment-input" placeholder="Add a thoughtful comment…" maxlength="2000"></textarea><button class="btn btn-primary" id="share-comment-btn" type="button">Post comment</button></div>':'<div class="share-note">Sign in to comment, reply, like comments, or rate this journal.</div>')+'</div></section><div class="share-note">This view is read-only. The owner controls the original workspace and can revoke this link at any time.</div></div></div>';
  }
  function publicShell(){document.body.classList.add('bl-share-mode');var root=document.createElement('div');root.id='bl-share-public';root.innerHTML='<div class="share-public"><div class="share-empty">Loading shared journal…</div></div>';document.body.appendChild(root);return root;}
  function loadPublic(root){var c=client();if(!c){root.innerHTML='<div class="share-public"><div class="share-empty">The journal service is still loading. Refresh in a moment.</div></div>';return;}c.rpc('get_public_journal_share',{p_token:shareToken}).then(function(r){if(r.error||!r.data){root.innerHTML='<div class="share-public"><div class="share-empty">This share link is invalid or has been revoked.</div></div>';return;}publicShare=r.data;return c.rpc('get_public_share_social',{p_token:shareToken}).then(function(s){renderPublic(root,s.data||{});});});}
  function renderPublic(root,social){root.innerHTML=publicMarkup(publicShare,social);root.querySelectorAll('[data-share-rate]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to rate this journal');return;}client().rpc('rate_public_share',{p_token:shareToken,p_stars:Number(b.dataset.shareRate)}).then(function(r){if(r.error)toast(r.error.message);else{renderPublic(root,r.data||{});}});});});root.querySelectorAll('[data-share-like]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to like comments');return;}client().rpc('toggle_public_share_comment_like',{p_token:shareToken,p_comment_id:b.dataset.shareLike}).then(function(r){if(r.error)toast(r.error.message);else refreshPublic(root);});});});root.querySelectorAll('[data-share-reply]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to reply');return;}shareReplyParentId=b.dataset.shareReply;var input=root.querySelector('#share-comment-input');if(input){input.placeholder='Write a reply…';input.focus();}});});var post=root.querySelector('#share-comment-btn');if(post)post.addEventListener('click',function(){var input=root.querySelector('#share-comment-input');if(!input.value.trim())return;post.disabled=true;client().rpc('create_public_share_comment',{p_token:shareToken,p_body:input.value.trim(),p_parent_id:shareReplyParentId}).then(function(r){post.disabled=false;if(r.error)toast(r.error.message);else{shareReplyParentId=null;refreshPublic(root);}});});}
  function refreshPublic(root){client().rpc('get_public_journal_share',{p_token:shareToken}).then(function(r){if(r.data){publicShare=r.data;return client().rpc('get_public_share_social',{p_token:shareToken});}}).then(function(s){if(s&&s.data)renderPublic(root,s.data);});}
  function waitForClient(cb,tries){if(client()){cb();return;}if((tries||0)>100)return setTimeout(function(){cb();},0);setTimeout(function(){waitForClient(cb,(tries||0)+1);},100);}
  function syncShares(){var c=client();if(!c||!user()||syncTimer)return;syncTimer=setTimeout(function(){syncTimer=null;},3000);c.from('journal_shares').select('id,workspace_id').eq('owner_id',user().id).is('revoked_at',null).then(function(r){if(r.error)return;(r.data||[]).forEach(function(s){var w=workspaces().filter(function(x){return x.id===s.workspace_id;})[0];if(w)c.from('journal_shares').update({snapshot:snapshotFor(w),updated_at:new Date().toISOString()}).eq('id',s.id).eq('owner_id',user().id);});});}
  addStyles();
  if(shareToken){var root=publicShell();waitForClient(function(){loadPublic(root);socialTimer=setInterval(function(){if(publicShare)refreshPublic(root);},BL_SHARE_POLL);});}
  else {addOwnerUI();document.addEventListener('DOMContentLoaded',function(){setInterval(syncShares,12000);installResetGuard();});}
})();
