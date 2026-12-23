(function () {
  'use strict';
  var BL_SHARE_POLL = 5000;
  var shareToken = new URLSearchParams(location.search).get('share');
  var shareCache = [];
  var publicShare = null;
  var socialTimer = null;
  var syncTimer = null;
  var shareSnapshotSignatures = {};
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
  // Only upload what the owner chose to share. Ticking "off" a section used to just hide it in the viewer; the data was still
  // downloadable by anyone with the link. Screenshots, rules, playbook and weekly reviews are never shared.
  function filterSnapshot(snap,sec){
    snap=snap||{}; sec=sec||{};
    var showStats=sec.dashboard!==false||sec.trades!==false||sec.calendar!==false||sec.performance!==false||sec.propfirm!==false;
    var st=snap.settings||{};
    return {
      trades:showStats?(Array.isArray(snap.trades)?snap.trades:[]).map(function(t){var c=Object.assign({},t);delete c.screenshot;if(sec.notes===false)delete c.notes;return c;}):[],
      notes:sec.notes===false?[]:(Array.isArray(snap.notes)?snap.notes:[]),
      psychLog:sec.psychology===false?[]:(Array.isArray(snap.psychLog)?snap.psychLog:[]),
      propCfg:sec.propfirm===false?{}:(snap.propCfg||{}),
      settings:{name:st.name||'',currency:st.currency||'USD'}
    };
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
  function toast(message) { if (typeof window.toast === 'function') window.toast(message); else console.warn('[BullsLedger]',message); }
  function shareConfirm(message, cb) {
    var old=document.getElementById('bl-share-confirm'); if(old)old.remove();
    var el=document.createElement('div');el.id='bl-share-confirm';el.className='share-reset-modal';
    el.innerHTML='<div class="share-reset-card" role="dialog" aria-modal="true"><h2>Confirm action</h2><p>'+esc(message)+'</p><div class="share-reset-actions"><button class="btn btn-ghost" data-share-confirm-cancel type="button">Cancel</button><button class="btn btn-danger" data-share-confirm-ok type="button">Continue</button></div></div>';
    document.body.appendChild(el);
    el.querySelector('[data-share-confirm-cancel]').onclick=function(){el.remove();};
    el.querySelector('[data-share-confirm-ok]').onclick=function(){el.remove();cb();};
  }
  function brandSource() {
    var brand = document.querySelector('.brand-word-img');
    return brand ? (brand.currentSrc || brand.src) : '/bullsledger-full.png';
  }
  function localProfileAvatar() {
    if(typeof window.blGetProfileAvatar==='function'){
      var accountValue=window.blGetProfileAvatar();
      if(accountValue)return accountValue;
    }
    var value = window.settings && window.settings.avatar;
    if (!value) {
      try { value = (JSON.parse(localStorage.getItem('forge_settings') || '{}') || {}).avatar; } catch (e) {}
    }
    value = String(value || '');
    return /^(https?:\/\/|data:image\/(?:png|jpe?g|webp|gif);base64,)/i.test(value) ? value : '';
  }
  function ownerMetadata() {
    var me=user()||{}, meta=me.user_metadata||{}, profile=window.accountProfile||{};
    var name=typeof window.userDisplayName==='function' ? window.userDisplayName() : '';
    return {display_name:String(name||meta.display_name||'Trader'),account_id:String(profile.account_id||meta.account_id||''),avatar_url:localProfileAvatar()||String(meta.avatar_url||meta.picture||'')};
  }
  function defaultSections() { return {dashboard:true,trades:true,calendar:true,performance:true,psychology:true,notes:true,propfirm:true}; }
  function sectionLabelList(sections) {
    sections=sections||defaultSections();var labels=[];
    if(sections.dashboard!==false)labels.push('Dashboard');if(sections.trades!==false)labels.push('Trades');if(sections.calendar!==false)labels.push('Calendar');
    if(sections.performance!==false)labels.push('Performance');if(sections.psychology!==false)labels.push('Psychology');if(sections.notes!==false)labels.push('My Notes');if(sections.propfirm!==false)labels.push('Prop Firm');
    return labels.join(' · ');
  }
  function shareCheck(label, attrs, disabled) {
    return '<label class="share-check'+(disabled?' share-check-disabled':'')+'"><input class="share-check-input" type="checkbox" '+(attrs||'')+(disabled?' disabled':'')+'><span class="share-check-box" aria-hidden="true"></span><span>'+esc(label)+'</span></label>';
  }
  function syncCurrentAvatarMetadata() {
    var c = client(), me = user(), avatar = localProfileAvatar();
    if (!c || !me || !c.auth || typeof c.auth.updateUser !== 'function') return;
    var signature = me.id + ':' + avatar;
    if (window.__blAvatarSyncSignature === signature) return;
    window.__blAvatarSyncSignature = signature;
    c.auth.updateUser({data:{avatar_url:avatar || null}}).catch(function (e) {
      console.warn('[BullsLedger] avatar metadata sync failed', e);
      window.__blAvatarSyncSignature = '';
    });
  }

  function addStyles() {
    var style = document.createElement('style');
    style.textContent = [
      '.share-shell{width:min(980px,100%);margin:0 auto}',
      '.share-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:16px}',
      '.share-sub{color:var(--tq);font-size:12px;margin-top:3px}',
      '.share-tabs{display:flex;gap:6px;border-bottom:1px solid var(--b1);margin-bottom:14px}',
      '.share-tab{border:0;background:transparent;color:var(--tq);padding:9px 11px;font:inherit;font-size:12px;cursor:pointer;border-bottom:2px solid transparent}',
      '.share-tab.active{color:var(--ts);border-bottom-color:var(--greend)}',
      '.share-create{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-bottom:14px}',
      '.share-options{border:1px solid var(--b1);border-radius:8px;padding:10px 12px;margin:0 0 12px;color:var(--ts);font-size:11px}.share-options-title{font-weight:600;margin-bottom:7px}.share-options-grid{display:flex;flex-wrap:wrap;gap:8px 14px}.share-check{display:inline-flex!important;gap:7px;align-items:center;color:var(--tq);cursor:pointer;user-select:none}.share-check-input{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important}.share-check-box{width:17px;height:17px;flex:0 0 17px;display:inline-grid;place-items:center;border:1px solid #59616c;border-radius:4px;background:#0f1113;transition:background .12s,border-color .12s,box-shadow .12s}.share-check-box::after{content:"";width:8px;height:4px;border:2px solid #08110c;border-top:0;border-right:0;transform:rotate(-45deg) scale(0);transition:transform .12s ease}.share-check-input:checked + .share-check-box{background:#4ade80;border-color:#4ade80;box-shadow:0 0 0 2px rgba(74,222,128,.1)}.share-check-input:checked + .share-check-box::after{transform:rotate(-45deg) scale(1)}.share-check-input:focus-visible + .share-check-box{outline:2px solid #818cf8;outline-offset:2px}.share-check-disabled{cursor:default;opacity:.72}',
      '.share-list{display:grid;gap:10px}',
      '.share-row{border:1px solid var(--b1);background:var(--s1);border-radius:10px;padding:13px}',
      '.share-row-top{display:flex;justify-content:space-between;gap:10px}',
      '.share-row-title{font-weight:600;color:var(--tp)}',
      '.share-row-meta{font-size:11px;color:var(--tq);margin-top:4px}',
      '.share-row-link{display:block;color:var(--greend);font-size:11px;word-break:break-all;margin-top:9px}',
      '.share-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:1.5px;color:var(--ts);font-size:13px;margin-top:9px}',
      '.share-row-sections{font-size:11px;color:var(--tq);line-height:1.5;margin-top:8px}',
      '.share-row-actions{display:flex;gap:6px;justify-content:flex-end;margin-top:10px}',
      '.share-muted{color:var(--tq);font-size:12px}',
      '.share-public{min-height:100vh;background:var(--bg,#090a0b);color:var(--tp,#f4f5f7);padding:32px 18px 70px}',
      '.share-public-inner{width:min(1080px,100%);margin:0 auto}',
      '.share-public-header{display:flex;align-items:center;justify-content:space-between;gap:18px;border-bottom:1px solid var(--b1,#24272a);padding-bottom:18px;margin-bottom:22px}',
      '.share-brand{display:flex;align-items:center;min-height:44px}.share-brand img{display:block;width:220px;height:auto;max-height:58px;object-fit:contain;object-position:left center;border-radius:0;background:transparent}',
      '.share-public-title{font-size:26px;margin:0}',
      '.share-public-sub{color:#969da7;margin:6px 0 0;font-size:13px}',
      '.share-stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}',
      '.share-stat{border:1px solid var(--b1,#24272a);background:#101214;border-radius:10px;padding:13px}',
      '.share-stat-label{color:#969da7;font-size:11px}',
      '.share-stat-value{font-size:20px;font-weight:650;margin-top:6px}',
      '.share-stat-sub{color:#777f8a;font-size:11px;margin-top:4px}',
      '.share-section{border:1px solid var(--b1,#24272a);background:#101214;border-radius:10px;margin-top:14px;overflow:hidden}',
      '.share-section h2{font-size:14px;margin:0;padding:14px 16px;border-bottom:1px solid var(--b1,#24272a)}',
      '.share-section-body{padding:16px}',
      '.share-table{width:100%;border-collapse:collapse;font-size:12px}',
      '.share-table th,.share-table td{text-align:left;padding:11px 14px;border-bottom:1px solid #202326}',
      '.share-table th{color:#969da7;font-weight:500}',
      '.share-positive{color:#4ade80}.share-negative{color:#f87171}',
      '.share-chart-wrap{position:relative}.share-eq{position:relative;width:100%}.share-eq svg{display:block;overflow:visible;touch-action:pan-y}.share-eq .g{stroke:rgba(255,255,255,.06);stroke-width:1}.share-eq .z{stroke:rgba(255,255,255,.24);stroke-width:1;stroke-dasharray:3 4}.share-eq text{fill:#7c828b;font-size:11px;font-family:Inter,system-ui,sans-serif}.share-eq .fa{fill:rgba(74,222,128,.13)}.share-eq .fr{fill:rgba(248,113,113,.13)}.share-eq .la,.share-eq .lr{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.share-eq .la{stroke:#4ade80}.share-eq .lr{stroke:#f87171}.share-eq .cl{stroke:rgba(255,255,255,.28);stroke-width:1}.share-eq .tip{position:absolute;pointer-events:none;z-index:2;min-width:150px;max-width:240px;padding:9px 11px;border-radius:9px;background:#141516;border:1px solid rgba(255,255,255,.14);box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:12px;line-height:1.5;color:#d0d6e0}.share-eq .tip b{display:block;font-size:14px;font-weight:600}.share-eq .tip span{display:block;color:#8d929b}.share-eq .tip i{font-style:normal}.share-eq .p{color:#4ade80}.share-eq .n{color:#f87171}',
      '.share-mini-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}',
      '.share-mini-list{display:grid;gap:8px}.share-mini-row{display:flex;justify-content:space-between;gap:10px;color:#cbd1d9;font-size:12px}',
      '.share-social{padding:14px 16px}',
      '.share-rating{display:flex;align-items:center;gap:4px;margin-bottom:12px}',
      '.share-star{border:0;background:transparent;color:#626973;font-size:22px;cursor:pointer;padding:1px}.share-star.on{color:#fbbf24}',
      '.share-comment{border-top:1px solid #202326;padding:12px 0}.share-comment-inner{display:flex;gap:10px;align-items:flex-start}',
      '.share-avatar{width:30px;height:30px;flex:0 0 30px;border-radius:50%;object-fit:cover;background:#1a1e22;border:1px solid #30343a}',
      '.share-avatar-fallback{display:grid;place-items:center;color:#d9dee6;font-weight:700;font-size:12px}',
      '.share-comment-meta{font-size:11px;color:#969da7}.share-comment-body{font-size:13px;margin:5px 0;white-space:pre-wrap}.share-account-id{display:inline-flex;align-items:center;margin-left:4px;padding:1px 5px;border:1px solid #30343a;border-radius:4px;background:#17191c;color:#aab1bb;font-size:10px;font-weight:600;line-height:1.3}.share-founder-badge-wrap{position:relative;display:inline-flex;align-items:center;margin-left:5px;vertical-align:-4px;z-index:20}.share-founder-badge{width:21px;height:21px;display:inline-block;object-fit:contain;filter:drop-shadow(0 0 4px rgba(251,191,36,.3))}.share-founder-badge-wrap::after{content:attr(data-tooltip);position:absolute;left:50%;bottom:calc(100% + 8px);transform:translate(-50%,4px);padding:5px 8px;border:1px solid #3a4048;border-radius:6px;background:#171a1f;color:#f5f7fa;font-size:11px;font-weight:600;line-height:1;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s ease,transform .15s ease;box-shadow:0 6px 18px rgba(0,0,0,.35)}.share-founder-badge-wrap:hover::after,.share-founder-badge-wrap:focus-within::after{opacity:1;transform:translate(-50%,0)}',
      '.share-comment-actions{display:flex;gap:8px}.share-small-btn{border:1px solid #30343a;background:transparent;color:#b9c0ca;border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer}',
      '.share-screenshot-btn{margin-left:6px}.share-screenshot-overlay{position:fixed;inset:0;z-index:10001;display:grid;place-items:center;background:rgba(0,0,0,.86);padding:20px;cursor:pointer}.share-screenshot-overlay img{max-width:min(1100px,94vw);max-height:88vh;object-fit:contain;border-radius:10px;border:1px solid #30343a}',
      '.share-replies{margin:9px 0 0 40px;padding-left:12px;border-left:2px solid #25292d}.share-replies .share-comment{padding:8px 0}',
      '.share-comment-form{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px;margin-top:12px}.share-comment-form textarea{min-height:44px;max-height:88px;resize:vertical}.share-post-btn{width:auto;padding:6px 12px;font-size:12px;white-space:nowrap}',
      '.share-empty{padding:24px;text-align:center;color:#969da7}.share-note{color:var(--tq);font-size:11px;margin-top:10px}',
      '.share-reset-modal{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:rgba(0,0,0,.72);padding:18px}',
      '.share-reset-card{width:min(480px,100%);background:var(--s1,#151719);border:1px solid rgba(248,113,113,.35);border-radius:16px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,.42)}',
      '.share-reset-card h2{margin:0 0 8px;color:var(--redd,#f87171);font-size:19px}.share-reset-card p{color:var(--tq);font-size:13px;line-height:1.6}',
      '.share-reset-card label{display:flex;gap:11px;align-items:flex-start;color:var(--ts);font-size:13px;line-height:1.45;margin:18px 0}',
      '.share-reset-card input[type=checkbox]{appearance:none;width:20px;height:20px;flex:0 0 20px;margin:0;border:1px solid #59616c;border-radius:6px;background:#0f1113;display:grid;place-items:center;cursor:pointer}',
      '.share-reset-card input[type=checkbox]::after{content:"";width:10px;height:6px;border:2px solid #08110c;border-top:0;border-right:0;transform:rotate(-45deg) scale(0);transition:transform .12s ease}',
      '.share-reset-card input[type=checkbox]:checked{background:#4ade80;border-color:#4ade80}.share-reset-card input[type=checkbox]:checked::after{transform:rotate(-45deg) scale(1)}',
      '.share-reset-progress{height:5px;border-radius:99px;background:#25292d;overflow:hidden;margin:12px 0 18px}.share-reset-progress span{display:block;height:100%;width:0;background:#f87171;transition:width 1s linear}',
      '.share-reset-actions{display:flex;justify-content:flex-end;gap:7px}',
      'body.bl-share-mode> :not(#bl-share-public){display:none!important}',
      '@media(max-width:720px){.share-create{grid-template-columns:1fr}.share-stat-grid{grid-template-columns:repeat(2,1fr)}.share-public{padding:20px 12px 50px}.share-public-header{align-items:flex-start;flex-direction:column}.share-brand img{width:190px;max-height:50px}.share-table{font-size:11px}.share-table th:nth-child(3),.share-table td:nth-child(3),.share-table th:nth-child(5),.share-table td:nth-child(5){display:none}.share-mini-grid{grid-template-columns:1fr}.share-replies{margin-left:20px}}'
    ].join('');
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
    box.innerHTML=tabs+'<div class="share-create"><select id="share-workspace-select">'+options+'</select><input id="share-title-input" maxlength="80" placeholder="Share title (optional)"><button class="btn btn-primary" id="share-create-btn" type="button">Share workspace</button></div><div class="share-options"><div class="share-options-title">Choose what viewers can see in this share</div><div class="share-options-grid">'+shareCheck('Dashboard','checked',true)+shareCheck('Trades','checked',true)+shareCheck('Calendar','checked',true)+shareCheck('Performance','id="share-section-performance" checked',false)+shareCheck('Psychology','id="share-section-psychology" checked',false)+shareCheck('My Notes','id="share-section-notes" checked',false)+shareCheck('Prop Firm','id="share-section-propfirm" checked',false)+'</div><div class="share-note">These settings apply only to the share you create now. Existing shares keep their own settings and can be edited below.</div></div><div class="share-note">Dashboard, Trades, and Calendar are always included. You will receive a unique 10-character code and a live link.</div><div id="share-list" class="share-list" style="margin-top:14px"><div class="share-empty">Loading shares…</div></div>';
    wireShareTabs(box);
    document.getElementById('share-create-btn').addEventListener('click', createShare);
    loadShares();
  }
  function wireShareTabs(box){box.querySelectorAll('[data-share-tab]').forEach(function(b){b.addEventListener('click',function(){shareTab=b.dataset.shareTab;renderShares();});});}
  function renderViewTab(box,tabs){
    var joined=joinedJournals();
    box.innerHTML=tabs+'<div class="share-create"><input id="share-join-code" autocapitalize="characters" maxlength="10" placeholder="Enter 10-character share code"><button class="btn btn-primary" id="share-join-btn" type="button">Add shared journal</button></div><div class="share-note">Enter a generated code someone shared with you. Shared journals remain read-only and can be removed from your list at any time.</div><div id="joined-share-list" class="share-list" style="margin-top:14px"></div>';
    wireShareTabs(box);
    var list=document.getElementById('joined-share-list');
    list.innerHTML=joined.length?joined.map(function(s){return '<div class="share-row"><div class="share-row-top"><div><div class="share-row-title">'+esc(s.title||'Shared journal')+'</div><div class="share-row-meta">Added '+new Date(s.added_at||Date.now()).toLocaleDateString()+'</div></div><div class="share-row-actions"><button class="share-small-btn" data-joined-open="'+esc(s.token)+'">Open</button><button class="share-small-btn" data-joined-remove="'+esc(s.token)+'">Remove</button></div></div><div class="share-code">Code: '+esc(s.token)+'</div></div>';}).join(''):'<div class="share-empty">No shared journals saved yet.</div>';
    document.getElementById('share-join-btn').addEventListener('click',joinShareCode);
    list.querySelectorAll('[data-joined-open]').forEach(function(b){b.addEventListener('click',function(){location.href=shareUrl(b.dataset.joinedOpen);});});
    list.querySelectorAll('[data-joined-remove]').forEach(function(b){b.addEventListener('click',function(){saveJoined(joined.filter(function(s){return s.token!==b.dataset.joinedRemove;}));renderShares();});});
  }
  function joinShareCode(){
    var code=(document.getElementById('share-join-code').value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    if(!/^[A-Z0-9]{10}$/.test(code)){toast('Enter the 10-character share code');return;}
    var c=client(), btn=document.getElementById('share-join-btn'); if(!c)return; btn.disabled=true;
    c.rpc('get_public_journal_share',{p_token:code}).then(function(r){btn.disabled=false;if(r.error||!r.data){toast('That share code is invalid or has been revoked');return;}var list=joinedJournals().filter(function(s){return s.token!==code;});list.unshift({token:code,title:r.data.title||'Shared journal',added_at:new Date().toISOString()});saveJoined(list);renderShares();toast('Shared journal added');});
  }
  function loadShares(){
    var c=client(), list=document.getElementById('share-list'); if(!c||!user()||!list)return;
    c.from('journal_shares').select('id,token,workspace_id,title,created_at,updated_at,revoked_at,snapshot').eq('owner_id',user().id).order('created_at',{ascending:false}).then(function(r){
      if(r.error){list.innerHTML='<div class="share-empty">Sharing is not enabled yet. Run share-feature.sql in Supabase.</div>';return;}
      shareCache=r.data||[]; if(!shareCache.length){list.innerHTML='<div class="share-empty">No shares yet. Create one when you are ready to show a workspace.</div>';return;}
      list.innerHTML=shareCache.map(function(s){var w=workspaces().filter(function(x){return x.id===s.workspace_id;})[0];var revoked=!!s.revoked_at;var sections=s.snapshot&&s.snapshot.sections||defaultSections();return '<div class="share-row"><div class="share-row-top"><div><div class="share-row-title">'+esc(s.title||'Shared journal')+'</div><div class="share-row-meta">'+esc(w?w.name:'Workspace')+' · '+(revoked?'Revoked':'Active')+'</div></div><div class="share-row-meta">'+new Date(s.updated_at||s.created_at).toLocaleDateString()+'</div></div><div class="share-row-sections">Visible: '+esc(sectionLabelList(sections))+'</div>'+(revoked?'':'<div class="share-code">Code: '+esc(s.token)+'</div><a class="share-row-link" target="_blank" rel="noopener" href="'+esc(shareUrl(s.token))+'">'+esc(shareUrl(s.token))+'</a><div class="share-row-actions"><button class="share-small-btn" data-share-copy="'+esc(s.token)+'">Copy link</button><button class="share-small-btn" data-share-edit-sections="'+esc(s.id)+'">Edit sections</button><button class="share-small-btn" data-share-revoke="'+esc(s.id)+'">Revoke</button></div>')+'</div>';}).join('');
      list.querySelectorAll('[data-share-copy]').forEach(function(b){b.addEventListener('click',function(){var u=shareUrl(b.dataset.shareCopy);if(navigator.clipboard)navigator.clipboard.writeText(u).then(function(){toast('Share link copied');});else toast('Copy the link shown on screen');});});
      list.querySelectorAll('[data-share-edit-sections]').forEach(function(b){b.addEventListener('click',function(){var share=shareCache.filter(function(s){return String(s.id)===String(b.dataset.shareEditSections);})[0];if(share)openShareSectionsEditor(share);});});
      list.querySelectorAll('[data-share-revoke]').forEach(function(b){b.addEventListener('click',function(){shareConfirm('Revoke this share link? Viewers will no longer be able to open it.',function(){c.from('journal_shares').update({revoked_at:new Date().toISOString()}).eq('id',b.dataset.shareRevoke).eq('owner_id',user().id).then(function(){renderShares();toast('Share link revoked');});});});});
    });
  }
  function createShare(){
    var c=client(), sel=document.getElementById('share-workspace-select'), title=document.getElementById('share-title-input'); if(!c||!user()||!sel)return;
    var w=workspaces().filter(function(x){return x.id===sel.value;})[0]; if(!w){toast('Create a workspace first');return;}
    var label=(title.value||w.name||'Shared journal').trim(), b=document.getElementById('share-create-btn'); b.disabled=true;
    var sections={dashboard:true,trades:true,calendar:true,performance:!!document.getElementById('share-section-performance').checked,psychology:!!document.getElementById('share-section-psychology').checked,notes:!!document.getElementById('share-section-notes').checked,propfirm:!!document.getElementById('share-section-propfirm').checked};
    createShareAttempt(c,w,label,sections,b,0);
  }
  function createShareAttempt(c,w,label,sections,button,attempt){
    var token=randomToken();
    var snap=filterSnapshot(snapshotFor(w)||{},sections);snap.sections=sections;snap.owner=ownerMetadata();
    c.from('journal_shares').insert({owner_id:user().id,workspace_id:w.id,token:token,title:label,snapshot:snap}).select('token').single().then(function(r){
      if(r.error&&r.error.code==='23505'&&attempt<10){createShareAttempt(c,w,label,sections,button,attempt+1);return;}
      button.disabled=false;
      if(r.error){toast(r.error.message||'Could not create share');return;}
      renderShares();toast('Share created with code '+token);
    });
  }

  function openShareSectionsEditor(share){
    var old=document.getElementById('bl-share-sections-editor');if(old)old.remove();
    var sections=Object.assign(defaultSections(),(share.snapshot&&share.snapshot.sections)||{});
    var modal=document.createElement('div');modal.id='bl-share-sections-editor';modal.className='share-reset-modal';
    modal.innerHTML='<div class="share-reset-card" role="dialog" aria-modal="true"><h2>Edit share sections</h2><p>Choose what viewers can see in this share. Dashboard, Trades, and Calendar are always included.</p><div class="share-options-grid" style="display:grid;gap:10px;margin:16px 0">'+shareCheck('Dashboard','checked',true)+shareCheck('Trades','checked',true)+shareCheck('Calendar','checked',true)+shareCheck('Performance','data-edit-section="performance" '+(sections.performance!==false?'checked':''),false)+shareCheck('Psychology','data-edit-section="psychology" '+(sections.psychology!==false?'checked':''),false)+shareCheck('My Notes','data-edit-section="notes" '+(sections.notes!==false?'checked':''),false)+shareCheck('Prop Firm','data-edit-section="propfirm" '+(sections.propfirm!==false?'checked':''),false)+'</div><div class="share-reset-actions"><button class="btn btn-ghost" data-edit-sections-cancel type="button">Cancel</button><button class="btn btn-primary" data-edit-sections-save type="button">Save sections</button></div></div>';
    document.body.appendChild(modal);
    modal.querySelector('[data-edit-sections-cancel]').onclick=function(){modal.remove();};
    modal.querySelector('[data-edit-sections-save]').onclick=function(){
      var next=Object.assign({},sections);modal.querySelectorAll('[data-edit-section]').forEach(function(input){next[input.dataset.editSection]=!!input.checked;});
      var snap=Object.assign({},share.snapshot||{});snap.sections=next;var c=client();if(!c||!user())return;
      var save=modal.querySelector('[data-edit-sections-save]');save.disabled=true;
      c.from('journal_shares').update({snapshot:snap,updated_at:new Date().toISOString()}).eq('id',share.id).eq('owner_id',user().id).then(function(r){if(r.error){toast(r.error.message||'Could not update share');save.disabled=false;return;}modal.remove();renderShares();toast('Share sections updated');});
    };
  }

  function installResetGuard(){
    var old=document.getElementById('reset-btn'); if(!old||old.dataset.blResetGuard)return;
    var btn=old.cloneNode(true); btn.dataset.blResetGuard='1'; old.parentNode.replaceChild(btn,old); btn.addEventListener('click',openResetGuard);
  }
  function openResetGuard(){
    var existing=document.getElementById('share-reset-modal'); if(existing){existing.remove();}
    var modal=document.createElement('div');
    modal.id='share-reset-modal';
    modal.className='share-reset-modal';
    modal.innerHTML='<div class="share-reset-card" role="dialog" aria-modal="true"><h2>Reset all data</h2><p>This permanently deletes your trades, notes, psychology logs, settings, workspaces, and cloud journal data. There is no undo or recovery.</p><div class="share-reset-progress" aria-hidden="true"><span id="share-reset-progress-bar"></span></div><label><input id="share-reset-confirm" type="checkbox"> <span>I understand that everything will be permanently deleted and cannot be recovered.</span></label><div class="share-reset-actions"><button class="btn btn-ghost" id="share-reset-cancel" type="button">Cancel</button><button class="btn btn-danger" id="share-reset-submit" type="button" disabled>Wait 15 seconds</button></div></div>';
    document.body.appendChild(modal);
    var check=modal.querySelector('#share-reset-confirm'), submit=modal.querySelector('#share-reset-submit'), progress=modal.querySelector('#share-reset-progress-bar'), remaining=15;
    var tick=setInterval(function(){remaining--;progress.style.width=((15-remaining)/15*100)+'%';submit.textContent=remaining>0?'Wait '+remaining+' seconds':'Reset everything';if(remaining<=0){clearInterval(tick);submit.disabled=!check.checked;}},1000);
    check.addEventListener('change',function(){if(remaining<=0)submit.disabled=!check.checked;});
    modal.querySelector('#share-reset-cancel').addEventListener('click',function(){clearInterval(tick);modal.remove();});
    submit.addEventListener('click',function(){if(submit.disabled)return;clearInterval(tick);var u=user(),c=client(),a=appBridge();if(typeof a.resetAll==='function')a.resetAll();else if(typeof window.resetAll==='function')window.resetAll();try{localStorage.removeItem(joinedKey());}catch(e){}if(c&&u)c.from('journal_shares').update({revoked_at:new Date().toISOString()}).eq('owner_id',u.id).is('revoked_at',null);modal.remove();toast('Everything was reset');});
  }

  function tradePnl(t){return Number(t&&((t.pnl!=null?t.pnl:(t.profit!=null?t.profit:t.net_pnl))))||0;}
  function statData(snapshot){
    var raw=Array.isArray(snapshot.trades)?snapshot.trades:[], ordered=raw.slice().sort(function(a,b){return String(a.date||a.created_at||'').localeCompare(String(b.date||b.created_at||''));});
    var pnl=0,wins=0,losses=0,be=0,grossWin=0,grossLoss=0,eq=0,peak=0,maxDD=0,current=0,best=0,curve=[],daily={},symbols={};
    ordered.forEach(function(t){
      var p=tradePnl(t), result=t.result||(p>0?'Win':p<0?'Loss':'BE'); pnl+=p; eq+=p; peak=Math.max(peak,eq); maxDD=Math.max(maxDD,peak-eq);
      if(p>0||result==='Win'){wins++;grossWin+=Math.max(0,p);current++;best=Math.max(best,current);} else if(p<0||result==='Loss'){losses++;grossLoss+=Math.min(0,p);current=0;} else {be++;current=0;}
      var date=String(t.date||'').slice(0,10)||'Unknown'; daily[date]=(daily[date]||0)+p;
      var symbol=t.symbol||t.ticker||'Unknown'; if(!symbols[symbol])symbols[symbol]={pnl:0,trades:0}; symbols[symbol].pnl+=p; symbols[symbol].trades++;
      curve.push({date:date,pnl:eq,trade:p,symbol:symbol});
    });
    var ps=Array.isArray(snapshot.psychLog)?snapshot.psychLog:[], discipline=ps.map(function(p){return Number(p.discipline)||0;}).filter(function(n){return n>0;}), emotions={};
    ps.forEach(function(p){var e=p.emotion||'Unspecified';emotions[e]=(emotions[e]||0)+1;});
    var emotion=Object.keys(emotions).sort(function(a,b){return emotions[b]-emotions[a];})[0]||'—';
    var dailyRows=Object.keys(daily).sort().slice(-14).map(function(date){return{date:date,pnl:daily[date]};});
    var topSymbols=Object.keys(symbols).map(function(symbol){return{symbol:symbol,pnl:symbols[symbol].pnl,trades:symbols[symbol].trades};}).sort(function(a,b){return Math.abs(b.pnl)-Math.abs(a.pnl);}).slice(0,6);
    return {trades:raw,pnl:pnl,win:raw.length?Math.round(wins/raw.length*100):0,wins:wins,losses:losses,be:be,grossWin:grossWin,grossLoss:grossLoss,profitFactor:grossLoss?grossWin/Math.abs(grossLoss):grossWin?Infinity:0,avgWin:wins?grossWin/wins:0,avgLoss:losses?Math.abs(grossLoss)/losses:0,maxDD:maxDD,current:current,best:best,curve:curve,daily:dailyRows,topSymbols:topSymbols,psychology:ps,avgDiscipline:discipline.length?discipline.reduce(function(a,n){return a+n;},0)/discipline.length:0,commonEmotion:emotion};
  }
  function chartMarkup(points){
    return points.length ? '<div class="share-chart-wrap"><div id="share-equity-chart" class="share-eq" role="img" aria-label="Equity curve"></div></div>' : '<div class="share-empty">No equity data yet.</div>';
  }
  function drawShareChart(points){
    var host=document.getElementById('share-equity-chart'); if(!host)return;
    var data=[{date:'',v:0,t:0,sym:''}].concat(points.map(function(p){return{date:p.date,v:Number(p.pnl)||0,t:Number(p.trade)||0,sym:p.symbol||''};}));
    var n=data.length, uid='bl'+Math.random().toString(36).slice(2,7), lastW=0;
    function axis(v){var a=Math.abs(v),s=a>=1000?(a/1000).toFixed(a>=10000?0:1).replace(/\.0$/,'')+'k':String(Math.round(a));return(v<0?'-':'')+'$'+s;}
    function full(v){return(v<0?'-':'+')+'$'+Math.abs(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});}
    function dlabel(d){if(!d||d==='Unknown')return'';var x=new Date(d+'T12:00:00');return isNaN(x)?d:x.toLocaleDateString('en-US',{month:'short',day:'numeric'});}
    function render(){
      var W=host.clientWidth||640, H=Math.max(230,Math.min(340,Math.round(W*.4))), m={l:50,r:14,t:14,b:28}, iw=W-m.l-m.r, ih=H-m.t-m.b;
      lastW=W;
      var min=0,max=0; data.forEach(function(p){if(p.v<min)min=p.v;if(p.v>max)max=p.v;}); if(min===max){max=1;min=-1;}
      var span=max-min, step=Math.pow(10,Math.floor(Math.log10(span/4))), e=span/4/step; step*=e>=7.5?10:e>=3.5?5:e>=1.5?2:1;
      var lo=Math.floor(min/step)*step, hi=Math.ceil(max/step)*step;
      function X(i){return m.l+(n===1?iw/2:i*iw/(n-1));} function Y(v){return m.t+(hi-v)/(hi-lo)*ih;}
      var y0=Y(0), line='';
      data.forEach(function(p,i){line+=(i?'L':'M')+X(i).toFixed(1)+' '+Y(p.v).toFixed(1);});
      var area=line+'L'+X(n-1).toFixed(1)+' '+y0.toFixed(1)+'L'+X(0).toFixed(1)+' '+y0.toFixed(1)+'Z';
      var grid='',lab='';
      for(var v=lo;v<=hi+step/2;v+=step){var yy=Y(v).toFixed(1),zero=Math.abs(v)<step/1000;grid+='<line class="'+(zero?'z':'g')+'" x1="'+m.l+'" x2="'+(W-m.r)+'" y1="'+yy+'" y2="'+yy+'"/>';lab+='<text x="'+(m.l-8)+'" y="'+(+yy+3.5)+'" text-anchor="end">'+axis(v)+'</text>';}
      var idx=n>2?[1,Math.round((n)/2),n-1]:[n-1], seen={}, xl='';
      idx.forEach(function(i,k){if(seen[i]||!data[i]||!data[i].date)return;seen[i]=1;xl+='<text x="'+X(i).toFixed(1)+'" y="'+(H-8)+'" text-anchor="'+(k===0&&n>2?'start':i===n-1?'end':'middle')+'">'+dlabel(data[i].date)+'</text>';});
      var last=data[n-1], col=last.v>=0?'#4ade80':'#f87171';
      host.innerHTML='<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'"><defs><clipPath id="'+uid+'a"><rect x="0" y="0" width="'+W+'" height="'+y0.toFixed(1)+'"/></clipPath><clipPath id="'+uid+'b"><rect x="0" y="'+y0.toFixed(1)+'" width="'+W+'" height="'+H+'"/></clipPath></defs>'+
        grid+lab+xl+'<path class="fa" d="'+area+'" clip-path="url(#'+uid+'a)"/><path class="fr" d="'+area+'" clip-path="url(#'+uid+'b)"/><path class="la" d="'+line+'" clip-path="url(#'+uid+'a)"/><path class="lr" d="'+line+'" clip-path="url(#'+uid+'b)"/>'+
        '<circle cx="'+X(n-1).toFixed(1)+'" cy="'+Y(last.v).toFixed(1)+'" r="3.5" fill="'+col+'"/><g class="cur" style="display:none"><line class="cl" y1="'+m.t+'" y2="'+(H-m.b)+'"/><circle r="4.5" fill="#fff" stroke="'+col+'" stroke-width="2"/></g></svg><div class="tip" style="display:none"></div>';
      var svg=host.querySelector('svg'), cur=svg.querySelector('.cur'), cl=svg.querySelector('.cl'), dot=cur.querySelector('circle'), tip=host.querySelector('.tip');
      function show(ev){
        var r=host.getBoundingClientRect(), px=(ev.touches?ev.touches[0].clientX:ev.clientX)-r.left, i=Math.round((px-m.l)/iw*(n-1)); i=Math.max(0,Math.min(n-1,i));
        var p=data[i], x=X(i), y=Y(p.v); cur.style.display=''; cl.setAttribute('x1',x); cl.setAttribute('x2',x); dot.setAttribute('cx',x); dot.setAttribute('cy',y);
        tip.innerHTML=i===0?'<b>Start</b><span>Equity $0.00</span>':'<b class="'+(p.v>=0?'p':'n')+'">'+esc(full(p.v))+'</b><span>Trade '+i+(dlabel(p.date)?' · '+esc(dlabel(p.date)):'')+(p.sym?' · '+esc(p.sym):'')+'</span><span>This trade <i class="'+(p.t>=0?'p':'n')+'">'+esc(full(p.t))+'</i></span>';
        tip.style.display=''; var tw=tip.offsetWidth||170, left=x+14; if(left+tw>W)left=x-tw-14; tip.style.left=Math.max(4,left)+'px'; tip.style.top=Math.max(4,Math.min(y-24,H-70))+'px';
      }
      function hide(){cur.style.display='none';tip.style.display='none';}
      host.onpointermove=show; host.onpointerdown=show; host.onpointerleave=hide;
    }
    render();
    if(window.ResizeObserver){ if(window.__blShareRO)window.__blShareRO.disconnect(); window.__blShareRO=new ResizeObserver(function(){if(host.clientWidth&&host.clientWidth!==lastW)render();}); window.__blShareRO.observe(host); }
  }

  function avatarMarkup(c){var name=String(c.display_name||'Trader'), initial=esc(name.trim().charAt(0).toUpperCase()||'T'), avatar=c.avatar_url||((user()&&c.user_id===user().id)?localProfileAvatar():'');return avatar?'<img class="share-avatar" src="'+esc(avatar)+'" alt="'+esc(name)+'" decoding="async">':'<span class="share-avatar share-avatar-fallback">'+initial+'</span>';}
  function commentMarkup(c,children){
    var actions='<button class="share-small-btn" data-share-like="'+esc(c.id)+'">♥︎ '+Number(c.likes||0)+'</button><button class="share-small-btn" data-share-reply="'+esc(c.id)+'">Reply</button>'+(c.user_id===((user()||{}).id)?'<button class="share-small-btn" data-share-edit="'+esc(c.id)+'">Edit</button>':'')+(c.can_delete?'<button class="share-small-btn" data-share-delete="'+esc(c.id)+'">Delete</button>':'');
    var idBadge=c.account_id?'<span class="share-account-id">[ID: '+esc(c.account_id)+']</span>':'';
    var founderBadge=String(c.account_id||'')==='1'?'<span class="share-founder-badge-wrap" data-tooltip="Founder" tabindex="0"><img class="share-founder-badge" src="/founder-badge.png" alt="Founder" aria-label="Founder"></span>':'';
    var edited=c.edited||((c.updated_at&&c.created_at)&&new Date(c.updated_at)>new Date(c.created_at));
    var old=edited&&c.original_body?'<button class="share-small-btn" data-share-original="'+esc(c.id)+'">Original</button>':'';
    return '<div class="share-comment" data-share-comment="'+esc(c.id)+'"><div class="share-comment-inner">'+avatarMarkup(c)+'<div style="min-width:0;flex:1"><div class="share-comment-meta">'+esc(c.display_name||'Trader')+idBadge+founderBadge+' · '+new Date(c.created_at).toLocaleString()+(edited?' · edited':'')+'</div><div class="share-comment-body">'+esc(c.body)+'</div><div class="share-comment-actions">'+actions+old+'</div>'+(children?'<div class="share-replies">'+children+'</div>':'')+'</div></div></div>';
  }
  function commentsMarkup(comments){
    if(!comments.length)return '<div class="share-muted">No comments yet.</div>';
    var byParent={}; comments.forEach(function(c){var key=c.parent_id||'root';(byParent[key]||(byParent[key]=[])).push(c);});
    function render(list){return(list||[]).map(function(c){return commentMarkup(c,render(byParent[c.id]));}).join('');}
    return render(byParent.root);
  }
  // FIX: insertBefore() only accepts a DIRECT child. querySelector('.share-section:last-child') can return a nested element,
  // which threw NotFoundError and stopped the rest of the page (comment box, ratings, likes) from being wired up.
  function lastDirectSection(host){
    var kids=host.children, last=null;
    for(var i=0;i<kids.length;i++){ if(kids[i].classList&&kids[i].classList.contains('share-section'))last=kids[i]; }
    return last;
  }
  function applyShareSections(root){
    var snap=(publicShare&&publicShare.snapshot)||{}, sections=snap.sections||{};
    var owner=snap.owner||{}, top=root.querySelector('.share-public-title');
    if(top&&!root.querySelector('[data-share-owner]')){var ownerCard=document.createElement('div');ownerCard.dataset.shareOwner='1';ownerCard.style.cssText='display:flex;align-items:center;gap:9px;margin:0 0 12px;color:#cbd1d9;font-size:12px';var av=owner.avatar_url?'<img class="share-avatar" src="'+esc(owner.avatar_url)+'" alt="'+esc(owner.display_name||'Trader')+'">':'<span class="share-avatar share-avatar-fallback">'+esc(String(owner.display_name||'Trader').charAt(0).toUpperCase())+'</span>';ownerCard.innerHTML=av+'<span>Shared by <strong>'+esc(owner.display_name||'Trader')+'</strong> '+(owner.account_id?'<span class="share-account-id">[ID: '+esc(owner.account_id)+']</span>':'')+(String(owner.account_id||'')==='1'?'<span class="share-founder-badge-wrap" data-tooltip="Founder" tabindex="0"><img class="share-founder-badge" src="/founder-badge.png" alt="Founder"></span>':'')+'</span>';top.parentNode.insertBefore(ownerCard,top.nextSibling);}
    function sectionByTitle(title){return Array.prototype.find.call(root.querySelectorAll('.share-section'),function(s){var h=s.querySelector('h2');return h&&h.textContent.trim()===title;});}
    if(sections.performance===false){var eq=sectionByTitle('Equity curve');if(eq)eq.style.display='none';var minis=root.querySelector('.share-mini-grid');if(minis)minis.style.display='none';}
    if(sections.psychology===false){var psy=sectionByTitle('Performance psychology');if(psy)psy.style.display='none';}
    if(sections.notes!==false){var notes=Array.isArray(snap.notes)?snap.notes:[];var host=root.querySelector('.share-public-inner');if(host&&!root.querySelector('[data-share-optional="notes"]')){var card=document.createElement('section');card.className='share-section';card.dataset.shareOptional='notes';card.innerHTML='<h2>My Notes</h2><div class="share-section-body">'+(notes.length?notes.slice(0,12).map(function(n){return '<div class="share-mini-row" style="display:block;margin-bottom:10px"><strong>'+esc(n.title||'Note')+'</strong><div class="share-muted" style="white-space:pre-wrap;margin-top:3px">'+esc(n.content||'')+'</div></div>';}).join(''):'<div class="share-muted">No notes shared yet.</div>')+'</div>';var social=lastDirectSection(host);host.insertBefore(card,social||null);}}
    if(sections.propfirm!==false){var p=snap.propCfg||{};if(p.enabled){var host2=root.querySelector('.share-public-inner');if(host2&&!root.querySelector('[data-share-optional="propfirm"]')){var pc=document.createElement('section');pc.className='share-section';pc.dataset.shareOptional='propfirm';pc.innerHTML='<h2>Prop Firm</h2><div class="share-section-body"><div class="share-mini-grid"><div class="share-mini-row"><span>Firm</span><strong>'+esc(p.name||'Challenge')+'</strong></div><div class="share-mini-row"><span>Account</span><strong>'+esc(money(p.account||0))+'</strong></div><div class="share-mini-row"><span>Trailing mode</span><strong>'+esc(p.trailing||'none')+'</strong></div><div class="share-mini-row"><span>Consistency rule</span><strong>'+esc(String(p.consist||30)+'%')+'</strong></div></div></div>';var social2=lastDirectSection(host2);host2.insertBefore(pc,social2||null);}}}
  }
  function publicMarkup(data,social){
    var snap=data.snapshot||{}, st=statData(snap), ts=st.trades.slice().sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''));}).slice(0,20);
    var rows=ts.length?ts.map(function(t){var p=tradePnl(t);return '<tr><td>'+esc(t.date||'—')+(t.time?' <small>'+esc(t.time)+'</small>':'')+'</td><td>'+esc(t.symbol||t.ticker||'—')+'</td><td>'+esc(t.side||'—')+'</td><td class="'+(p>=0?'share-positive':'share-negative')+'">'+esc(money(p))+'</td><td>'+esc(t.result||(p>0?'Win':p<0?'Loss':'BE'))+(t.screenshot?' <button class="share-small-btn share-screenshot-btn" data-share-screenshot="'+esc(t.screenshot)+'" type="button">View screenshot</button>':'')+'</td></tr>';}).join(''):'<tr><td colspan="5" class="share-empty">No trades shared yet.</td></tr>';
    var rating=(social&&social.rating)||{average:0,count:0,mine:null}, stars=[1,2,3,4,5].map(function(i){return '<button class="share-star '+(rating.mine&&i<=rating.mine?'on':'')+'" data-share-rate="'+i+'" type="button" aria-label="Rate '+i+' stars">★</button>';}).join('');
    var comments=(social&&social.comments)||[], signed=!!user();
    var daily=st.daily.length?st.daily.map(function(d){return '<div class="share-mini-row"><span>'+esc(d.date)+'</span><strong class="'+(d.pnl>=0?'share-positive':'share-negative')+'">'+esc(money(d.pnl))+'</strong></div>';}).join(''):'<div class="share-muted">No daily results yet.</div>';
    var symbols=st.topSymbols.length?st.topSymbols.map(function(s){return '<div class="share-mini-row"><span>'+esc(s.symbol)+' <small>('+s.trades+')</small></span><strong class="'+(s.pnl>=0?'share-positive':'share-negative')+'">'+esc(money(s.pnl))+'</strong></div>';}).join(''):'<div class="share-muted">No symbol data yet.</div>';
    var psychology=st.psychology.length?'<div class="share-mini-grid"><div class="share-mini-row"><span>Entries logged</span><strong>'+st.psychology.length+'</strong></div><div class="share-mini-row"><span>Average discipline</span><strong>'+st.avgDiscipline.toFixed(1)+'/10</strong></div><div class="share-mini-row"><span>Most common emotion</span><strong>'+esc(st.commonEmotion)+'</strong></div></div>':'<div class="share-muted">No psychology entries shared yet.</div>';
    return '<div class="share-public"><div class="share-public-inner"><div class="share-public-header"><div><div class="share-brand"><img src="'+esc(brandSource())+'" alt="BullsLedger"></div><div class="share-public-sub">Read-only workspace share · updates automatically</div></div><a class="share-small-btn" href="/home">Back</a></div><h1 class="share-public-title">'+esc(data.title||'Shared journal')+'</h1><p class="share-public-sub">Last updated '+new Date(data.updated_at||Date.now()).toLocaleString()+'</p><div class="share-stat-grid"><div class="share-stat"><div class="share-stat-label">Total P&amp;L</div><div class="share-stat-value '+(st.pnl>=0?'share-positive':'share-negative')+'">'+esc(money(st.pnl))+'</div><div class="share-stat-sub">'+st.trades.length+' trades</div></div><div class="share-stat"><div class="share-stat-label">Win rate</div><div class="share-stat-value">'+st.win+'%</div><div class="share-stat-sub">'+st.wins+'W · '+st.losses+'L · '+st.be+'BE</div></div><div class="share-stat"><div class="share-stat-label">Profit factor</div><div class="share-stat-value">'+(isFinite(st.profitFactor)?st.profitFactor.toFixed(2):'∞')+'</div><div class="share-stat-sub">Gross wins / losses</div></div><div class="share-stat"><div class="share-stat-label">Average win / loss</div><div class="share-stat-value">'+esc(money(st.avgWin))+' / '+esc(money(-st.avgLoss))+'</div><div class="share-stat-sub">Per closed trade</div></div><div class="share-stat"><div class="share-stat-label">Max drawdown</div><div class="share-stat-value share-negative">'+esc(money(-st.maxDD))+'</div><div class="share-stat-sub">From peak equity</div></div><div class="share-stat"><div class="share-stat-label">Current streak</div><div class="share-stat-value">'+st.current+' '+(st.current===1?'win':'wins')+'</div><div class="share-stat-sub">Best: '+st.best+'</div></div></div><section class="share-section"><h2>Equity curve</h2><div class="share-section-body">'+chartMarkup(st.curve)+'</div></section><div class="share-mini-grid"><section class="share-section"><h2>Daily P&amp;L</h2><div class="share-section-body share-mini-list">'+daily+'</div></section><section class="share-section"><h2>Top symbols</h2><div class="share-section-body share-mini-list">'+symbols+'</div></section></div><section class="share-section"><h2>Performance psychology</h2><div class="share-section-body">'+psychology+'</div></section><section class="share-section"><h2>Recent trades</h2><table class="share-table"><thead><tr><th>Date</th><th>Symbol</th><th>Side</th><th>P&amp;L</th><th>Result</th></tr></thead><tbody>'+rows+'</tbody></table></section><section class="share-section"><h2>Community feedback</h2><div class="share-social"><div class="share-rating"><span class="share-muted">'+(Number(rating.average)||0).toFixed(1)+' / 5 · '+Number(rating.count||0)+' ratings</span>'+stars+'</div><div id="share-comments">'+commentsMarkup(comments)+'</div>'+(signed?'<div class="share-comment-form"><textarea id="share-comment-input" placeholder="Add a thoughtful comment…" maxlength="2000"></textarea><button class="btn btn-primary share-post-btn" id="share-comment-btn" type="button">Post comment</button></div>':'<div class="share-note">Sign in to comment, reply, like comments, or rate this journal.</div>')+'</div></section></div></div>';
  }
  function publicShell(){document.body.classList.add('bl-share-mode');var root=document.createElement('div');root.id='bl-share-public';root.innerHTML='<div class="share-public"><div class="share-empty">Loading shared journal…</div></div>';document.body.appendChild(root);return root;}
  function loadPublic(root){var c=client();if(!c){root.innerHTML='<div class="share-public"><div class="share-empty">The journal service is still loading. Refresh in a moment.</div></div>';return;}c.rpc('get_public_journal_share',{p_token:shareToken}).then(function(r){if(r.error||!r.data){root.innerHTML='<div class="share-public"><div class="share-empty">This share link is invalid or has been revoked.</div></div>';return;}publicShare=r.data;return c.rpc('get_public_share_social',{p_token:shareToken}).then(function(s){renderPublic(root,s.data||{});});});}
  function wireCommentEditing(root){
    root.querySelectorAll('[data-share-edit]').forEach(function(btn){btn.addEventListener('click',function(){var host=btn.closest('[data-share-comment]'),body=host&&host.querySelector('.share-comment-body');if(!host||!body)return;var original=body.textContent;body.innerHTML='<textarea class="share-edit-input" maxlength="2000">'+esc(original)+'</textarea><div class="share-comment-actions" style="margin-top:5px"><button class="share-small-btn" data-share-edit-save type="button">Save</button><button class="share-small-btn" data-share-edit-cancel type="button">Cancel</button></div>';var input=body.querySelector('textarea');body.querySelector('[data-share-edit-cancel]').onclick=function(){body.textContent=original;};body.querySelector('[data-share-edit-save]').onclick=function(){var value=input.value.trim();if(!value){toast('Comment cannot be empty');return;}client().rpc('edit_public_share_comment',{p_token:shareToken,p_comment_id:btn.dataset.shareEdit,p_body:value}).then(function(r){if(r.error)toast(r.error.message);else refreshPublic(root);});};input.focus();});});
    root.querySelectorAll('[data-share-original]').forEach(function(btn){btn.addEventListener('click',function(){var found=(publicShare&&publicShare.__social_comments||[]).filter(function(c){return c.id===btn.dataset.shareOriginal;})[0];if(found)toast('Original: '+found.original_body);});});
  }
  function wireShareScreenshots(root){root.querySelectorAll('[data-share-screenshot]').forEach(function(btn){btn.addEventListener('click',function(){var ov=document.createElement('div');ov.className='share-screenshot-overlay';ov.innerHTML='<img src="'+esc(btn.dataset.shareScreenshot)+'" alt="Shared trade screenshot">';ov.addEventListener('click',function(){ov.remove();});document.body.appendChild(ov);});});}
  function renderPublic(root,social){publicShare.__social_comments=(social&&social.comments)||[];root.innerHTML=publicMarkup(publicShare,social);applyShareSections(root);drawShareChart(statData(publicShare.snapshot||{}).curve);wireCommentEditing(root);wireShareScreenshots(root);root.querySelectorAll('[data-share-rate]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to rate this journal');return;}client().rpc('rate_public_share',{p_token:shareToken,p_stars:Number(b.dataset.shareRate)}).then(function(r){if(r.error)toast(r.error.message);else{renderPublic(root,r.data||{});}});});});root.querySelectorAll('[data-share-like]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to like comments');return;}client().rpc('toggle_public_share_comment_like',{p_token:shareToken,p_comment_id:b.dataset.shareLike}).then(function(r){if(r.error)toast(r.error.message);else refreshPublic(root);});});});root.querySelectorAll('[data-share-delete]').forEach(function(b){b.addEventListener('click',function(){shareConfirm('Delete this comment?',function(){client().rpc('delete_public_share_comment',{p_token:shareToken,p_comment_id:b.dataset.shareDelete}).then(function(r){if(r.error)toast(r.error.message);else refreshPublic(root);});});});});root.querySelectorAll('[data-share-reply]').forEach(function(b){b.addEventListener('click',function(){if(!user()){toast('Sign in to reply');return;}shareReplyParentId=b.dataset.shareReply;var input=root.querySelector('#share-comment-input');if(input){input.placeholder='Write a reply…';input.focus();}});});var post=root.querySelector('#share-comment-btn');if(post)post.addEventListener('click',function(){var input=root.querySelector('#share-comment-input');if(!input.value.trim())return;post.disabled=true;client().rpc('create_public_share_comment',{p_token:shareToken,p_body:input.value.trim(),p_parent_id:shareReplyParentId}).then(function(r){post.disabled=false;if(r.error)toast(r.error.message);else{shareReplyParentId=null;input.value='';input.placeholder='Add a thoughtful comment…';refreshPublic(root);}});});}
  function refreshPublic(root){client().rpc('get_public_journal_share',{p_token:shareToken}).then(function(r){if(r.data){publicShare=r.data;return client().rpc('get_public_share_social',{p_token:shareToken});}}).then(function(s){if(s&&s.data)renderPublic(root,s.data);});}
  function waitForClient(cb,tries){if(client()){cb();return;}if((tries||0)>100)return setTimeout(function(){cb();},0);setTimeout(function(){waitForClient(cb,(tries||0)+1);},100);}
  function syncShares(force){var c=client();if(!c||!user()||syncTimer)return;syncTimer=setTimeout(function(){syncTimer=null;},1200);c.from('journal_shares').select('id,workspace_id,snapshot').eq('owner_id',user().id).is('revoked_at',null).then(function(r){if(r.error)return;(r.data||[]).forEach(function(s){var w=workspaces().filter(function(x){return x.id===s.workspace_id;})[0];if(!w)return;var previous=s.snapshot||{},sec=previous.sections||defaultSections(),snap=filterSnapshot(snapshotFor(w)||{},sec);snap.sections=sec;snap.owner=ownerMetadata();var signature=''+JSON.stringify(snap);if(force||shareSnapshotSignatures[s.id]!==signature){shareSnapshotSignatures[s.id]=signature;c.from('journal_shares').update({snapshot:snap,updated_at:new Date().toISOString()}).eq('id',s.id).eq('owner_id',user().id);}});});}
  addStyles();
  if(shareToken){var root=publicShell();waitForClient(function(){loadPublic(root);socialTimer=setInterval(function(){if(publicShare)refreshPublic(root);},BL_SHARE_POLL);});}
  else {addOwnerUI();document.addEventListener('DOMContentLoaded',function(){syncCurrentAvatarMetadata();syncShares(true);setInterval(function(){syncShares(false);},4000);window.addEventListener('bl:workspace-updated',function(){syncCurrentAvatarMetadata();syncShares(true);});window.addEventListener('bl:account-profile-updated',function(){syncShares(true);});document.addEventListener('visibilitychange',function(){if(!document.hidden){syncCurrentAvatarMetadata();syncShares(true);}});installResetGuard();});}
})();
