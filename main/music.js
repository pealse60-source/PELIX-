'use strict';
// Music panel backend. Metadata comes from the site's own navigator.mediaSession (with DOM fallbacks);
// controls are sent to the service tab with site-specific selectors, label matching and a media-element fallback.
// VK Music exposes no <audio>/<video> on the page, so it is driven through its DOM player (state button,
// progress slider, volume slider) with real pointer/mouse event sequences for drag controls.
const { EventEmitter } = require('events');

const MUSIC_SERVICES = [
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', hosts: ['open.spotify.com', 'spotify.com'] },
  { id: 'ytmusic', name: 'YouTube Music', url: 'https://music.youtube.com/', hosts: ['music.youtube.com'] },
  { id: 'vk', name: 'VK Музыка', url: 'https://vk.com/music', hosts: ['vk.com', 'm.vk.com', 'vk.ru'] },
  { id: 'yandex', name: 'Яндекс Музыка', url: 'https://music.yandex.ru/', hosts: ['music.yandex.ru', 'music.yandex.com', 'music.yandex.by', 'music.yandex.kz'] }
];

const ART_LIMIT = 1500000;
const ART_TRIED_MAX = 200;

// Shared VK Music DOM adapter. VK's desktop player no longer exposes the old data-testid hooks:
// the state/next/prev buttons carry icon classes (play_circle_28, skip_forward_24, …) and the
// sliders are VKUI [role="slider"] elements (playback progress is labelled, volume is not).
// These helpers work both with the legacy markup and with the current player.
const VK_DOM_JS = `
    function vkRoot(){
      try {
        return document.querySelector('.AudioPlayerBlock__root') || document.querySelector('[class*="AudioPlayerBlock__root"]') || document.body || document;
      } catch(e){ return document; }
    }
    function parseVkClock(s){
      var m=/(\\d+):(\\d{2})(?::(\\d{2}))?/.exec(String(s||''));
      if(!m) return -1;
      return m[3]!==undefined ? (Number(m[1])*3600+Number(m[2])*60+Number(m[3])) : (Number(m[1])*60+Number(m[2]));
    }
    function vkAllSliders(){
      try { return Array.prototype.slice.call(vkRoot().querySelectorAll('[role="slider"]')); } catch(e){ return []; }
    }
    function vkSliderLabel(s){ try { return String(s.getAttribute('aria-label')||''); } catch(e){ return ''; } }
    function vkIsBufferSlider(s){ return /буф|buffer/i.test(vkSliderLabel(s)); }
    function vkIsProgressSlider(s){
      try {
        if(vkIsBufferSlider(s)) return false;
        if(/прогресс воспроизведения|playback\s*progress|play\s*progress/i.test(vkSliderLabel(s))) return true;
        if(vkSliderLabel(s)) return false;
        var c=String(s.getAttribute('class')||'');
        return /vkit-o1yFxU/.test(c) || /vkit-S6LppA/.test(c);
      } catch(e){ return false; }
    }
    function vkProgressSliders(){
      try {
        var old=Array.prototype.slice.call(document.querySelectorAll('[data-testid="audioplayerplaybackbody-progressbar"] [role="slider"], [data-testid="AudioPlayerBlock_ProgressBar"] [role="slider"]'));
        if(old.length) return old;
      } catch(e){}
      return vkAllSliders().filter(vkIsProgressSlider);
    }
    function vkVolumeSlider(){
      try { var old=document.querySelector('[data-testid="audioplayervolumeslider-bar-slider"]'); if(old) return old; } catch(e){}
      var ss=vkAllSliders();
      for(var i=0;i<ss.length;i++){ if(!vkIsProgressSlider(ss[i]) && !vkIsBufferSlider(ss[i])) return ss[i]; }
      return null;
    }
    function vkButtons(){ try { return Array.prototype.slice.call(vkRoot().querySelectorAll('button,[role="button"]')); } catch(e){ return []; } }
    function vkBtnIcon(b){
      try { var svg=b.querySelector ? b.querySelector('svg') : null; return svg ? String(svg.getAttribute('class')||'') : ''; } catch(e){ return ''; }
    }
    function vkBtnText(b){
      try { return [String(b.textContent||''), String(b.getAttribute('aria-label')||''), String(b.getAttribute('title')||'')].join(' ').replace(/\\s+/g,' ').trim(); } catch(e){ return ''; }
    }
    function vkFindButton(kind){
      var oldMap={
        play:['[data-testid="audio-player-controls-state-button"]','[data-testid="music_audio_player_play"]','[data-testid="music_audio_player_pause"]'],
        next:['[data-testid="audio-player-controls-forward-button"]','[data-testid="music_audio_player_next"]'],
        prev:['[data-testid="audio-player-controls-backward-button"]','[data-testid="music_audio_player_prev"]']
      };
      var olds=oldMap[kind]||[];
      for(var o=0;o<olds.length;o++){ var old=q(olds[o]); if(old) return old; }
      var bs=vkButtons();
      var iconRe = kind==='play' ? /play_circle|pause_circle|(^|[^a-z])(play|pause)[_-]?(24|28|[a-z_]*circle)/i : kind==='next' ? /skip_forward|skip_next|(^|[^a-z])next[_-]/i : /skip_back|skip_previous|(^|[^a-z])prev[_-]/i;
      var textRe = kind==='play' ? /(^|[^a-z])(play|pause)([^a-z]|$)|(^|\\s)\\u0441\\u043b\\u0443\\u0448\\u0430\\u0442\\u044c(\\s|$)|\\u043f\\u0430\\u0443\\u0437\\u0430/i : kind==='next' ? /(^|[^a-z])next([^a-z]|$)|\\u0441\\u043b\\u0435\\u0434\\u0443\\u044e\\u0449/i : /(^|[^a-z])(prev|previous)([^a-z]|$)|\\u043f\\u0440\\u0435\\u0434\\u044b\\u0434\\u0443\\u0449/i;
      for(var i=0;i<bs.length;i++){
        var b=bs[i], svg=vkBtnIcon(b), txt=vkBtnText(b);
        if(iconRe.test(svg)) return b;
        if(textRe.test(txt) && !/\\u0432\\u043f\\u0435\\u0440\\u0435\\u043c\\u0435\\u0448\\u043a\\u0443|shuffle/i.test(txt)) return b;
      }
      return null;
    }
    function vkStateBtn(){ return vkFindButton('play'); }
    function vkPlaying(){
      var b=vkStateBtn(); if(!b) return null;
      var cls=vkBtnIcon(b), lbl=vkBtnText(b), all=String(cls)+' '+String(lbl);
      if(/pause_circle|pause_24|(^|[^a-z])pause([^a-z]|$)|\\u043f\\u0430\\u0443\\u0437\\u0430/i.test(all)) return true;
      if(/play_circle|play_24|(^|[^a-z])play([^a-z]|$)|\\u0441\\u043b\\u0443\\u0448\\u0430\\u0442\\u044c/i.test(all)) return false;
      return null;
    }
    function vkAriaPct(){
      var ss=vkProgressSliders();
      for(var i=0;i<ss.length;i++){
        var s=ss[i], c=String(s.getAttribute('class')||'');
        if(c.indexOf('KvsSlA')>=0 && !vkIsBufferSlider(s)){
          var n=Number(s.getAttribute('aria-valuenow'));
          if(isFinite(n)) return n;
        }
      }
      return NaN;
    }
    function vkTimerSec(){
      try {
        var old=document.querySelector('[data-testid="AudioPlayerBlock_ProgressTimer"]') || document.querySelector('[data-testid="audioplayerplaybackbody-progresstime"]');
        if(old){ var ot=parseVkClock(old.textContent); if(ot>=0) return ot; }
        var els=vkRoot().querySelectorAll('span,time');
        for(var i=0;i<els.length;i++){
          var e=els[i], own='', bug=false;
          try { for(var k=0;k<e.childNodes.length;k++){ var cn=e.childNodes[k]; if(cn.nodeType===3) own+=cn.textContent; } } catch(e1){ bug=true; }
          own=String(own||'').replace(/\\s+/g,' ').trim();
          if(!own && bug) own=String(e.textContent||'').replace(/\\s+/g,' ').trim();
          if(/^\\d{1,2}:\\d{2}(?::\\d{2})?$/.test(own)){ var s=parseVkClock(own); if(s>=0) return s; }
        }
      } catch(e2){}
      return -1;
    }
`;

function detectService(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const s = MUSIC_SERVICES.find((x) => x.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
    return s ? s.id : '';
  } catch (_) { return ''; }
}

/** Script evaluated in the service tab (main world). Returns { ok, via }. */
function buildControlScript(action, value) {
  // Executed with a user gesture, so click()/play()/pause() are permitted.
  const a = JSON.stringify(String(action));
  const v = JSON.stringify(value === undefined ? null : value);
  return `(async function(){
    var action=${a}, value=${v};
    var host=String((typeof location!=='undefined' && location.hostname) || '').toLowerCase();
    var isVk=host.indexOf('vk.com')>=0 || host.indexOf('vk.ru')>=0;
    function q(sel){ try { return document.querySelector(sel); } catch(e){ return null; } }
    function qa(sel){ try { return Array.prototype.slice.call(document.querySelectorAll(sel)); } catch(e){ return []; } }
    function visible(el){
      if(!el) return false;
      try {
        var r=el.getBoundingClientRect();
        if(r.width<=0 && r.height<=0) return false;
        var cs=getComputedStyle(el);
        if(cs.display==='none' || cs.visibility==='hidden' || cs.pointerEvents==='none') return false;
      } catch(e){}
      return true;
    }
    function press(el){
      if(!el) return false;
      try { el.click(); return true; } catch(e){}
      try { el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,view:window})); return true; } catch(e2){}
      return false;
    }
    function clickAny(sel){
      if(!sel) return false;
      var list=Array.isArray(sel)?sel:[sel];
      for(var i=0;i<list.length;i++){ var el=q(list[i]); if(el && visible(el) && press(el)) return true; }
      return false;
    }
    function allMedia(){ try { return Array.prototype.slice.call(document.querySelectorAll('audio,video')); } catch(e){ return []; } }
    function media(){
      var all=allMedia(); var first=null;
      for(var i=0;i<all.length;i++){
        var m=all[i];
        if(!first && (m.readyState>0 || m.currentSrc || m.src)) first=m;
        if(!m.paused && !m.ended) return m;
      }
      return first || all[0] || null;
    }
    function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
    function applyMediaVolume(vol){
      var list=allMedia(); var touched=false;
      for(var i=0;i<list.length;i++){ try { list[i].muted=(vol===0); list[i].volume=vol; touched=true; } catch(e){} }
      return touched;
    }
    // ── VK Music DOM player helpers ──
    ${VK_DOM_JS}
    function vkTitle(){ var e=q('[data-testid="audioplayeraudioinfo-title"]') || q('[data-testid="music_audio_player_title"]'); return e ? String(e.textContent||'').trim() : ''; }
    function vkArtist(){ var e=q('[data-testid="AudioPlayerBlock_Authors"]') || q('[data-testid="music_audio_player_artist"]'); return e ? String(e.textContent||'').trim() : ''; }
    function vkSeekSlider(){
      var ss=vkProgressSliders(); var pick=null;
      for(var i=0;i<ss.length;i++){ var c=String(ss[i].getAttribute('class')||''); if(c.indexOf('KvsSlA')<0) pick=ss[i]; }
      if(pick) return pick;
      return ss.length ? ss[ss.length-1] : null;
    }
    function vkDuration(){
      var t=vkTimerSec(), p=vkAriaPct();
      if(t>=0 && isFinite(p) && p>0.5){ var est=t/(p/100); if(isFinite(est) && est>0) return Math.max(est, t); }
      return 0;
    }
    // VK sliders listen to pointer + mouse events (React/VKUI); a full sequence in this order moves them.
    function dragSlider(sl, ratio){
      if(!sl) return false;
      var r; try { r=sl.getBoundingClientRect(); } catch(e){ return false; }
      if(!r || !(r.width>0)) return false;
      var t=Math.max(0, Math.min(1, Number(ratio)||0));
      var x=r.left + t*r.width, y=r.top + r.height/2;
      function make(type, isPointer, extra){
        var init={bubbles:true, cancelable:true, composed:true, view:window, clientX:x, clientY:y, screenX:x, screenY:y, button:0, buttons:1};
        if(extra) for(var k in extra) init[k]=extra[k];
        try {
          if(isPointer && typeof window!=='undefined' && typeof window.PointerEvent==='function') return new window.PointerEvent(type, init);
          return new MouseEvent(type, init);
        } catch(e1){
          try { return new MouseEvent(type, init); } catch(e2){ return null; }
        }
      }
      var seq=[
        ['pointerdown', true, {pointerId:1, pointerType:'mouse', isPrimary:true, pressure:0.5, buttons:1}],
        ['mousedown', false, {buttons:1}],
        ['pointermove', true, {pointerId:1, pointerType:'mouse', isPrimary:true, pressure:1, buttons:1}],
        ['mousemove', false, {buttons:1}],
        ['pointerup', true, {pointerId:1, pointerType:'mouse', isPrimary:true, pressure:0, buttons:0}],
        ['mouseup', false, {buttons:0}],
        ['click', false, {buttons:0}]
      ];
      for(var i=0;i<seq.length;i++){
        var ev=make(seq[i][0], seq[i][1], seq[i][2]);
        if(ev){ try { sl.dispatchEvent(ev); } catch(e3){} }
      }
      return true;
    }
    function vkSetVolume(vol){ return dragSlider(vkVolumeSlider(), vol); }

    function snap(){
      var m=media(); var ms=navigator.mediaSession; var md=null; var ps='none';
      try { md=ms && ms.metadata ? ms.metadata : null; } catch(e){}
      try { ps=(ms && ms.playbackState) || 'none'; } catch(e2){}
      var title=md&&md.title?String(md.title):'', artist=md&&md.artist?String(md.artist):'';
      var vkPlay=isVk ? vkPlaying() : null;
      if(isVk){
        var vt=vkTitle(), va=vkArtist();
        if(vt) title=vt;
        if(va) artist=va;
      }
      var playing = vkPlay!==null ? vkPlay : ((m && !m.paused && !m.ended && m.readyState>0) || ps==='playing');
      var t=(m && isFinite(m.currentTime)) ? Number(m.currentTime) : null;
      if(isVk){ var tsec=vkTimerSec(); if(tsec>=0) t=tsec; }
      return { el:m, title:title, artist:artist, ps:ps, vk:vkPlay, t:t, playing:!!playing };
    }
    function playingNow(st){ return !!st.playing; }
    function labelOf(b){
      var parts=[];
      try { parts.push(b.getAttribute('aria-label')||''); parts.push(b.getAttribute('title')||''); parts.push(b.getAttribute('data-testid')||''); parts.push(b.getAttribute('data-test-id')||''); parts.push(b.id||''); parts.push(typeof b.className==='string'?b.className:''); } catch(e){}
      return parts.join(' ').toLowerCase();
    }
    function findBtn(re){
      var nodes=[]; try { nodes=Array.prototype.slice.call(document.querySelectorAll('button,[role="button"],tp-yt-paper-icon-button,yt-icon-button,[data-testid],[data-test-id]')); } catch(e){}
      for(var i=0;i<nodes.length;i++){ var b=nodes[i]; if(!visible(b)) continue; if(re.test(labelOf(b))){ if(press(b)) return true; } }
      return false;
    }
    var site='generic';
    if(host.indexOf('music.youtube.com')>=0) site='ytmusic';
    else if(host.indexOf('spotify.com')>=0) site='spotify';
    else if(host.indexOf('yandex')>=0) site='yandex';
    else if(isVk) site='vk';
    var SEL={
      ytmusic:{
        play:['#play-pause-button','tp-yt-paper-icon-button#play-pause-button','button[aria-label="Play"]','button[aria-label="Pause"]','button[aria-label*="Play"]','button[aria-label*="Pause"]'],
        next:['tp-yt-paper-icon-button.next-button','.next-button','#next-button','button[aria-label*="Next"]','button[aria-label*="Следующ"]'],
        prev:['tp-yt-paper-icon-button.previous-button','.previous-button','#previous-button','button[aria-label*="Previous"]','button[aria-label*="Предыдущ"]']
      },
      spotify:{
        play:['[data-testid="control-button-playpause"]','button[data-testid="control-button-playpause"]','button[aria-label="Play"]','button[aria-label="Pause"]','button[aria-label*="Play"]','button[aria-label*="Pause"]'],
        next:['[data-testid="control-button-skip-forward"]','button[aria-label*="Next"]','button[aria-label*="Следующ"]'],
        prev:['[data-testid="control-button-skip-back"]','button[aria-label*="Previous"]','button[aria-label*="Предыдущ"]']
      },
      yandex:{
        play:['button[data-test-id="ENABLE_CONTROL"]','[data-test-id="ENABLE_CONTROL"]','button[aria-label*="воспроизв"]','button[aria-label*="пауза"]','button[aria-label*="play" i]','button[aria-label*="pause" i]'],
        next:['button[data-test-id="NEXT_TRACK_BUTTON"]','[data-test-id="NEXT_TRACK_BUTTON"]','button[aria-label*="следующ"]','button[aria-label*="next" i]'],
        prev:['button[data-test-id="PREV_TRACK_BUTTON"]','[data-test-id="PREV_TRACK_BUTTON"]','button[aria-label*="предыдущ"]','button[aria-label*="previous" i]']
      },
      vk:{
        play:['[data-testid="audio-player-controls-state-button"]','[data-testid="music_audio_player_play"]','[data-testid="music_audio_player_pause"]','[data-testid*="audio_player_play"]','button[aria-label*="воспроизв"]','button[aria-label*="пауза"]'],
        next:['[data-testid="audio-player-controls-forward-button"]','[data-testid="music_audio_player_next"]','[data-testid*="audio_player_next"]','button[aria-label*="следующ"]'],
        prev:['[data-testid="audio-player-controls-backward-button"]','[data-testid="music_audio_player_prev"]','[data-testid*="audio_player_prev"]','button[aria-label*="предыдущ"]']
      },
      generic:{ play:[], next:[], prev:[] }
    };
    var cfg=SEL[site]||SEL.generic;
    var RE={
      play:/play[-_ ]?pause|playpause|play_button|pause_button|воспроизв|пауза|(^|[^a-z])play([^a-z]|$)|(^|[^a-z])pause([^a-z]|$)/,
      next:/skip[-_ ]?forward|next[-_ ]?(track|button|control)|следующ|(^|[^a-z])next([^a-z]|$)/,
      prev:/skip[-_ ]?back|previous|prev[-_ ]?(track|button|control)|предыдущ|(^|[^a-z])prev([^a-z]|$)/
    };

    if(action==='playpause'){
      if(isVk){
        var vkBefore=vkPlaying(); var vkBtn=vkStateBtn();
        if(vkBtn && visible(vkBtn) && press(vkBtn)){
          await sleep(300);
          var vkAfter=vkPlaying();
          if(vkBefore===null || vkAfter===null || vkAfter!==vkBefore) return { ok:true, via:'vk-button' };
          await sleep(420);
          vkAfter=vkPlaying();
          if(vkBefore===null || vkAfter===null || vkAfter!==vkBefore) return { ok:true, via:'vk-button' };
          return { ok:false };
        }
        // Older/embedded VK layouts may still expose labelled buttons or a real media element.
        var wasVk=playingNow(snap());
        if(findBtn(RE.play)){
          await sleep(260);
          if(playingNow(snap())!==wasVk) return { ok:true, via:'label' };
        }
        var mVk=media();
        if(mVk){
          try {
            if(wasVk){ mVk.pause(); }
            else { if(mVk.ended) mVk.currentTime=0; var pv=mVk.play(); if(pv && pv.catch) pv.catch(function(){}); }
            await sleep(100);
            return { ok: playingNow(snap())!==wasVk, via:'media' };
          } catch(eV){}
        }
        return { ok:false };
      }
      // Generic services: capture the playing state by value so the comparison after the click is meaningful.
      var wasPlaying=playingNow(snap()); var wantPlaying=!wasPlaying;
      if(clickAny(cfg.play)){
        await sleep(240);
        var after=snap();
        if(playingNow(after)!==wasPlaying) return { ok:true, via:'button' };
      }
      if(findBtn(RE.play)){
        await sleep(260);
        var a2=snap();
        if(playingNow(a2)!==wasPlaying) return { ok:true, via:'label' };
      }
      var m=media();
      if(m){
        try {
          if(wantPlaying){ if(m.ended) m.currentTime=0; var pr=m.play(); if(pr && pr.catch) pr.catch(function(){}); }
          else m.pause();
          await sleep(100);
          return { ok: playingNow(snap())===wantPlaying, via:'media' };
        } catch(e){}
      }
      return { ok:false };
    }

    if(action==='next' || action==='prev'){
      var b0=snap(); var sels=cfg[action]||[]; var clicked=false;
      if(isVk && !sels.some(function(s){ return !!q(s); })){
        var vbtn=vkFindButton(action);
        if(vbtn && visible(vbtn) && press(vbtn)){
          await sleep(360);
          var av=snap();
          if(!b0.title && !b0.artist) return { ok:true, via:'vk-button' };
          if(av.title!==b0.title || av.artist!==b0.artist) return { ok:true, via:'vk-button' };
          if(b0.t!==null && av.t!==null && av.t < b0.t - 1) return { ok:true, via:'vk-button' };
          return { ok:false };
        }
      }
      for(var i=0;i<sels.length;i++){
        var el=q(sels[i]); if(!el || !visible(el)) continue;
        if(!press(el)) continue;
        clicked=true;
        await sleep(360);
        var a3=snap();
        if(!b0.title && !b0.artist) return { ok:true, via:'selector' };
        if(a3.title!==b0.title || a3.artist!==b0.artist) return { ok:true, via:'selector' };
        if(b0.t!==null && a3.t!==null && a3.t < b0.t - 1) return { ok:true, via:'selector' };
      }
      if(findBtn(action==='next'?RE.next:RE.prev)){
        await sleep(360);
        var a4=snap();
        if(!b0.title && !b0.artist) return { ok:true, via:'label' };
        if(a4.title!==b0.title || a4.artist!==b0.artist) return { ok:true, via:'label' };
        if(clicked && b0.t!==null && a4.t!==null && a4.t < b0.t - 1) return { ok:true, via:'label' };
      }
      if(action==='next'){
        var mn=media();
        if(mn && isFinite(mn.duration) && mn.duration>0){ try { mn.currentTime=Math.max(0, mn.duration-0.25); return { ok:true, via:'media-end' }; } catch(e2){} }
      }
      return { ok:false };
    }

    if(action==='volume'){
      var vol=Number(value); if(!isFinite(vol)) return { ok:false };
      vol=Math.max(0, Math.min(1, vol));
      try { window.__pelixVol=vol; } catch(eW){}
      var vkOk=false;
      if(isVk && vkVolumeSlider()){
        if(vkSetVolume(vol)){
          await sleep(170);
          var vsl=vkVolumeSlider();
          if(vsl){
            var vnow=Number(vsl.getAttribute('aria-valuenow'));
            if(isFinite(vnow) && Math.abs(vnow - vol*100) <= 3) vkOk=true;
          }
          if(vkOk) return { ok:true, via:'vk-slider' };
        }
      }
      var touched=applyMediaVolume(vol);
      if(touched) return { ok:true, via:'media' };
      return { ok:false };
    }

    if(action==='seek'){
      var t=NaN, hint=0;
      if(typeof value==='number') t=Number(value);
      else if(value && typeof value==='object'){ t=Number(value.t); hint=Number(value.d)||0; }
      if(!isFinite(t)) return { ok:false };
      if(isVk){
        var svk=vkSeekSlider();
        var vdur=hint>0 ? hint : vkDuration();
        if(!(vdur>0)) vdur=vkDuration();
        if(svk && vdur>0){
          var vr=Math.max(0, Math.min(1, t/vdur));
          if(dragSlider(svk, vr)){ await sleep(200); return { ok:true, via:'vk-slider' }; }
        }
      }
      var ms=media();
      if(!ms) return { ok:false };
      var dur=(isFinite(ms.duration) && ms.duration>0) ? ms.duration : hint;
      if(!(dur>0)) dur=t;
      try { ms.currentTime=Math.max(0, Math.min(dur-0.1, t)); return { ok:true, via:'media' }; } catch(e4){ return { ok:false }; }
    }
    return { ok:false, error:'unknown_action' };
  })()`;
}

/** Probe evaluated in every open music-service tab. Returns the current track payload or null. */
function buildProbeScript() {
  return `(function(){
    try {
      var ms=navigator.mediaSession; var md=null; try { md=ms && ms.metadata ? ms.metadata : null; } catch(e0){}
      var host=String(location.hostname||'').toLowerCase();
      var isVk=host.indexOf('vk.com')>=0 || host.indexOf('vk.ru')>=0;
      function q(sel){ try { return document.querySelector(sel); } catch(e){ return null; } }
      function qa(sel){ try { return Array.prototype.slice.call(document.querySelectorAll(sel)); } catch(e){ return []; } }
      function text(sel){
        var el=q(sel); if(!el) return '';
        try { var attr=el.getAttribute && el.getAttribute('content'); if(attr) return String(attr).trim(); } catch(e){}
        return String(el.textContent||'').trim();
      }
      function cleanTitle(s){ return String(s||'').replace(/\\s*[-–—|·]\\s*(YouTube Music|Spotify(?: Web Player)?|Яндекс Музыка|VK Музыка|Музыка ВКонтакте)\\s*$/i,'').trim(); }
      function abs(u){ try { return u ? new URL(String(u), location.href).href : ''; } catch(e){ return ''; } }
      function parseClock(s){ var m=/(\\d+):(\\d{2})(?::(\\d{2}))?/.exec(String(s||'')); if(!m) return -1; return m[3]!==undefined ? (Number(m[1])*3600+Number(m[2])*60+Number(m[3])) : (Number(m[1])*60+Number(m[2])); }
      function dragSlider(sl, ratio){
        if(!sl) return false;
        var r; try { r=sl.getBoundingClientRect(); } catch(e){ return false; }
        if(!r || !(r.width>0)) return false;
        var x=r.left + Math.max(0, Math.min(1, ratio))*r.width, y=r.top + r.height/2;
        var seq=['pointerdown','mousedown','pointermove','mousemove','pointerup','mouseup','click'];
        for(var i=0;i<seq.length;i++){
          var ty=seq[i]; var isP=ty.indexOf('pointer')===0; var up=(ty==='pointerup'||ty==='mouseup'||ty==='click');
          var init={bubbles:true,cancelable:true,composed:true,view:window,clientX:x,clientY:y,screenX:x,screenY:y,button:0,buttons:up?0:1};
          if(isP){ init.pointerId=1; init.pointerType='mouse'; init.isPrimary=true; init.pressure=up?0:0.5; }
          var ev=null;
          try { ev=(isP && typeof window.PointerEvent==='function') ? new window.PointerEvent(ty, init) : new MouseEvent(ty, init); } catch(eE){ try { ev=new MouseEvent(ty, init); } catch(eE2){} }
          if(ev){ try { sl.dispatchEvent(ev); } catch(eD){} }
        }
        return true;
      }
      ${VK_DOM_JS}
      // Volume chosen in PELIX survives new media elements and VK player re-renders.
      var pv=-1; try { if(typeof window.__pelixVol==='number' && isFinite(window.__pelixVol)) pv=window.__pelixVol; } catch(eV){}
      if(pv>=0 && isVk){
        var vsl=vkVolumeSlider();
        if(vsl){
          var vnow=Number(vsl.getAttribute('aria-valuenow'));
          if(isFinite(vnow) && Math.abs(vnow - pv*100) > 3) dragSlider(vsl, pv);
        }
      }
      var all=document.querySelectorAll('video,audio'); var el=null, fallback=null;
      for(var i=0;i<all.length;i++){
        var m=all[i];
        if(pv>=0){ try { if(m.volume!==pv) m.volume=pv; m.muted=(pv===0); } catch(eM){} }
        if(!fallback && (m.readyState>0 || m.currentSrc || m.src)) fallback=m;
        if(!m.paused && !m.ended && m.readyState>0){ el=m; break; }
      }
      if(!el) el=fallback || all[0] || null;
      var elPlaying=!!(el && !el.paused && !el.ended && el.readyState>0);
      var title=md && md.title ? String(md.title) : '';
      var artist=md && md.artist ? String(md.artist) : '';
      var album=md && md.album ? String(md.album) : '';
      var artSrc='';
      if(md && md.artwork && md.artwork.length){
        for(var j=md.artwork.length-1;j>=0;j--){ var a=md.artwork[j]; if(a && a.src){ artSrc=String(a.src); break; } }
      }
      var vkState=null;
      if(isVk){
        vkState=vkPlaying();
        var vt=text('[data-testid="audioplayeraudioinfo-title"]') || text('[data-testid="music_audio_player_title"]');
        var va=text('[data-testid="AudioPlayerBlock_Authors"]') || text('[data-testid="music_audio_player_artist"]');
        if(vt) title=vt;
        if(va) artist=va;
        var vc=q('[data-testid="audioplayerplaybackbody-cover"] img') || q('[data-testid="AudioPlayerBlock_AudioCover"] img') || q('[data-testid="music_audio_player_cover"] img');
        if(vc) artSrc=String(vc.currentSrc || vc.src || '');
        // Current VK player exposes no data-testid attributes: fall back to labelled/icon buttons and
        // read the track from the media session metadata prepared by VK itself (title/artist/artwork).
      } else if((!title || !artist) && (el || title || artist)){
        var st='', sa='', simg='';
        if(host.indexOf('music.youtube.com')>=0){
          st=text('ytmusic-player-bar yt-formatted-string.title') || text('ytmusic-player-bar .title');
          sa=text('ytmusic-player-bar .byline a') || text('ytmusic-player-bar .byline');
          simg=((q('ytmusic-player-bar img.image') || q('ytmusic-player-bar #song-image img')) || {}).src || '';
        } else if(host.indexOf('spotify.com')>=0){
          st=text('[data-testid="context-item-info-title"]') || text('[data-testid="nowplaying-track-link"]');
          sa=text('[data-testid="context-item-info-artist"]');
          simg=((q('[data-testid="cover-art-image"]') || q('[data-testid="cover-art"] img')) || {}).src || '';
        } else if(host.indexOf('yandex')>=0){
          st=text('[data-test-id="TRACK_TITLE"]') || text('[class*="TrackTitle"]') || text('[class*="trackTitle"]');
          sa=text('[data-test-id="TRACK_ARTIST"]') || text('[class*="TrackArtist"]') || text('[class*="trackArtist"]');
          simg=((q('[class*="PlayerBarAlbumCover"] img') || q('[class*="AlbumCover"] img')) || {}).src || '';
        }
        if(!title && st) title=st;
        if(!artist && sa) artist=sa;
        if(!artSrc && simg) artSrc=simg;
      }
      if(!title && !artist && (el || md)){
        var og=text('meta[property="og:title"]') || text('meta[name="twitter:title"]');
        if(og) title=cleanTitle(og);
      }
      title=String(title||'').trim().slice(0,200); artist=String(artist||'').trim().slice(0,200); album=String(album||'').trim().slice(0,200);
      var mediaState='none'; try { mediaState=String((ms && ms.playbackState) || 'none'); } catch(e1){}
      var playing=vkState!==null ? vkState : (elPlaying || mediaState==='playing');
      var position=-1, duration=-1;
      if(el){
        try { if(isFinite(el.currentTime) && el.currentTime>=0) position=Number(el.currentTime); } catch(e2){}
        try { if(isFinite(el.duration) && el.duration>0) duration=Number(el.duration); } catch(e3){}
      }
      if(isVk){
        // VK has no media element: position is the timer, duration is estimated from the progress percent.
        var tsec=vkTimerSec();
        var pct=vkAriaPct();
        if(tsec>=0) position=tsec;
        if(tsec>=0 && isFinite(pct) && pct>0.5){ var est=tsec/(pct/100); if(isFinite(est) && est>0) duration=Math.max(est, tsec); }
      }
      if(position<0) position=0;
      if(!el && !title && !artist && !playing) return null;
      artSrc=abs(artSrc);
      return { title:title, artist:artist, album:album, artworkSrc:artSrc, playing:playing, position:position, duration:duration, mediaFound:!!el || vkState!==null, pageUrl:String(location.href||'') };
    } catch(e){ return null; }
  })()`;
}

const MUSIC_PROBE = buildProbeScript();

// VK's seek slider only reacts to trusted pointer input (the synthetic DOM sequence moves its fill but the
// player ignores it), so main asks the page where to press and injects real mouse input via sendInputEvent.
// Both small helpers share the slider lookup: interactive layer = the one without VKUI's KvsSlA fill class.
const VK_SLIDERS_JS = `${VK_DOM_JS}
      function vkSeekPick(){
        var list=vkProgressSliders(); var seek=null, visual=null;
        for(var i=0;i<list.length;i++){
          var c=String(list[i].getAttribute('class')||'');
          if(c.indexOf('KvsSlA')>=0){ if(!visual && !vkIsBufferSlider(list[i])) visual=list[i]; }
          else if(!seek) seek=list[i];
        }
        return { seek:seek || visual, visual:visual };
      }`;

function buildVkSeekGeometryScript(t, hintDur) {
  const arg = JSON.stringify({ t: Number(t) || 0, d: Number(hintDur) || 0 });
  return `(function(v){ /*pelix:vk-seek-geom*/
    try {
      var t=Number(v.t), hint=Number(v.d)||0;
      if(!isFinite(t) || t<0) return { ok:false };
      ${VK_SLIDERS_JS}
      var picked=vkSeekPick(); var seek=picked.seek, visual=picked.visual;
      if(!seek) return { ok:false };
      var dur=hint;
      if(!(dur>0)){
        var pct=vkAriaPct(); var tsec=vkTimerSec();
        if(!isFinite(pct) && visual){ var vp=Number(visual.getAttribute('aria-valuenow')); if(isFinite(vp)) pct=vp; }
        if(tsec>=0 && isFinite(pct) && pct>0.5 && tsec/(pct/100)>0) dur=tsec/(pct/100);
      }
      var r=seek.getBoundingClientRect();
      if(!r || !(r.width>0)) return { ok:false };
      var ratio = dur>0 ? Math.max(0, Math.min(1, t/dur)) : 0;
      return { ok:true, ratio:ratio, x:r.left + ratio*r.width, y:r.top + r.height/2, left:r.left, width:r.width };
    } catch(e){ return { ok:false }; }
  })(${arg})`;
}

function buildVkSeekCheckScript(ratio, t) {
  const arg = JSON.stringify({ r: Number(ratio) || 0, t: Number(t) || 0 });
  return `(function(v){ /*pelix:vk-seek-check*/
    try {
      ${VK_SLIDERS_JS}
      var picked=vkSeekPick(); var seek=picked.seek, visual=picked.visual;
      var want=Math.max(0, Math.min(1, Number(v.r)||0));
      var pctNow=NaN;
      if(visual){ var vn=Number(visual.getAttribute('aria-valuenow')); if(isFinite(vn)) pctNow=vn; }
      if(!isFinite(pctNow) && seek){ var sn=Number(seek.getAttribute('aria-valuenow')); if(isFinite(sn)) pctNow=sn; }
      if(isFinite(pctNow) && Math.abs(pctNow - want*100) <= 4) return { ok:true, by:'slider' };
      var tsec=vkTimerSec();
      if(tsec>=0 && Math.abs(tsec - Number(v.t)) <= 2.5) return { ok:true, by:'timer' };
      return { ok:false };
    } catch(e){ return { ok:false }; }
  })(${arg})`;
}

class MusicService extends EventEmitter {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.current = null; // {tabId, service, title, artist, album, artwork, artwork_src, playing, canNext, canPrev, position, duration, updatedAt, url}
    this.volume = 1;
    this._volumeSet = false;
    this.last = null; // last known track, kept after its tab closes so the panel can offer "Continue"
    this.lastService = '';
    this.lastUrl = '';
    this.probe = null; // set by main.js: async (tab) => probe payload and update
    this._artCache = new Map(); // artworkSrc -> data URL
    this._artTried = new Map(); // artworkSrc -> timestamp of the first attempt
    this._artPending = new Set();
    this._timers = new Set();
    // The Continue card survives restarts: the last track's metadata is persisted in profile settings.
    try {
      const saved = this.ctx.settings.get('music.last', null);
      if (saved && typeof saved === 'object') {
        const service = String(saved.service || '');
        const title = String(saved.title || ''), artist = String(saved.artist || '');
        if (service && (title || artist)) {
          const url = String(saved.url || '');
          this.last = {
            service, title, artist, album: String(saved.album || ''), artwork: '',
            artwork_src: String(saved.artwork_src || ''), duration: Number(saved.duration) || 0, url
          };
          this.lastService = service;
          if (/^https?:\/\//i.test(url) && detectService(url) === service) this.lastUrl = url;
        }
      }
    } catch (_) {}
  }

  _saveLast() {
    if (!this.last) return;
    try {
      this.ctx.settings.set('music.last', {
        service: this.last.service, title: this.last.title, artist: this.last.artist, album: this.last.album,
        artwork_src: this.last.artwork_src, duration: this.last.duration, url: this.lastUrl || this.last.url
      });
    } catch (_) {}
  }

  dispose() {
    for (const t of this._timers) { try { clearTimeout(t); } catch (_) {} }
    this._timers.clear();
    this._artPending.clear();
  }

  _t(key, vars) { try { return this.ctx.t ? this.ctx.t(key, vars) : key; } catch (_) { return key; } }
  get enabled() { return !!this.ctx.settings.get('modules.music', true); }

  updateFromPage(webContents, payload, tab) {
    if (!this.enabled || !tab || !payload) return;
    const service = detectService(payload.url || tab.url) || payload.service || '';
    if (!service) return;
    const prev = this.current && this.current.tabId === tab.id ? this.current : null;
    const title = String(payload.title || '').trim().slice(0, 200);
    const artist = String(payload.artist || '').trim().slice(0, 200);
    const playing = !!payload.playing;
    const hasMeta = !!(title || artist);
    if (!hasMeta && !playing && !prev) return;
    // Playback position comes from the service's own <audio>/<video> element (or VK's timer).
    const posNum = Number(payload.position), durNum = Number(payload.duration);
    const position = Number.isFinite(posNum) && posNum >= 0 ? posNum : (prev ? prev.position || 0 : 0);
    let duration = Number.isFinite(durNum) && durNum > 0 ? durNum : (prev ? prev.duration || 0 : 0);
    // VK's duration is estimated from a rounded 1 s timer and a moving percent, so consecutive estimates
    // of the same track can differ by a few percent: keep the previous value instead of re-broadcasting.
    if (prev && prev.duration > 0 && duration > 0 && prev.service === service && prev.title === title && prev.artist === artist) {
      if (Math.abs(duration - prev.duration) / prev.duration < 0.12) duration = prev.duration;
    }
    const incoming = String(payload.artworkSrc || '').trim();
    const dataDirect = /^data:image\//i.test(incoming) ? incoming : '';
    const cached = incoming && this._artCache.has(incoming) ? this._artCache.get(incoming) : '';
    const artwork = dataDirect || cached || (prev && prev.artwork_src === incoming ? prev.artwork || '' : '');
    const pageUrl = String(payload.pageUrl || '').trim();
    const next = {
      tabId: tab.id, service,
      title: title || (prev ? prev.title : ''),
      artist: artist || (prev ? prev.artist : ''),
      album: String(payload.album || (prev ? prev.album : '')).slice(0, 200),
      artwork, artwork_src: incoming,
      playing, canNext: payload.canNext !== false, canPrev: payload.canPrev !== false,
      position, duration, updatedAt: Date.now(), url: payload.url || tab.url
    };
    // Polling also reports the moving playback position. When nothing except the clock changed,
    // update the stored position in place without emitting (no state broadcast every second).
    if (prev) {
      const same = ['service', 'title', 'artist', 'album', 'artwork', 'artwork_src', 'playing', 'canNext', 'canPrev', 'duration', 'url'].every((k) => prev[k] === next[k]);
      if (same) {
        prev.position = position;
        prev.updatedAt = next.updatedAt;
        return;
      }
    }
    this.current = next;
    if (next.title || next.artist) {
      this.last = {
        service, title: next.title, artist: next.artist, album: next.album,
        artwork: next.artwork, artwork_src: incoming, duration: next.duration, url: next.url
      };
      this.lastService = service;
      if (pageUrl && /^https?:\/\//i.test(pageUrl) && detectService(pageUrl) === service) this.lastUrl = pageUrl;
      else if (!this.lastUrl || detectService(this.lastUrl) !== service) this.lastUrl = next.url;
      const l = this.last;
      const prevLast = prev && prev.service === service && prev.title === l.title && prev.artist === l.artist && prev.album === l.album && prev.artwork_src === l.artwork_src && prev.duration === l.duration && prev.url === l.url;
      if (!prevLast) this._saveLast();
    }
    this.emit('changed');
    if (incoming && !dataDirect && !cached && !this._artTried.has(incoming) && !this._artPending.has(incoming)) {
      if (this._artTried.size >= ART_TRIED_MAX) { const oldest = this._artTried.keys().next().value; this._artTried.delete(oldest); }
      this._artTried.set(incoming, Date.now());
      this._fetchArtwork(incoming);
    }
  }

  async _fetchArtwork(src) {
    if (!/^https?:\/\//i.test(src)) return;
    const ses = this.ctx && this.ctx.session;
    if (!ses || typeof ses.fetch !== 'function') return;
    this._artPending.add(src);
    try {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 6000) : null;
      if (timer && timer.unref) timer.unref();
      let res;
      try { res = await ses.fetch(src, { credentials: 'include', signal: ctrl ? ctrl.signal : undefined }); }
      finally { if (timer) clearTimeout(timer); }
      if (!res || !res.ok) return;
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!/^image\/(png|jpe?g|webp|gif|bmp|avif|x-icon|vnd\.microsoft\.icon)$/.test(type)) return;
      const len = Number(res.headers.get('content-length') || 0);
      if (len > ART_LIMIT) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > ART_LIMIT) return;
      const data = `data:${type};base64,${buf.toString('base64')}`;
      this._artCache.set(src, data);
      if (this._artCache.size > 80) { const oldest = this._artCache.keys().next().value; this._artCache.delete(oldest); }
      const cur = this.current;
      let touched = false;
      if (cur && cur.artwork_src === src) { cur.artwork = data; touched = true; }
      if (this.last && this.last.artwork_src === src) { this.last.artwork = data; touched = true; }
      if (touched && this.enabled) this.emit('changed');
    } catch (_) { /* artwork is optional: never break playback control because of it */ }
    finally { this._artPending.delete(src); }
  }

  /** Silent position/duration sync from the poller (no 'changed' event → no state broadcast). */
  syncPosition(tabId, payload) {
    const cur = this.current;
    if (!cur || cur.tabId !== tabId || !this.enabled || !payload) return;
    const pos = Number(payload.position), dur = Number(payload.duration);
    let dirty = false;
    if (Number.isFinite(pos) && pos >= 0 && Math.abs(pos - (Number(cur.position) || 0)) > 0.04) { cur.position = pos; dirty = true; }
    if (Number.isFinite(dur) && dur > 0 && Math.abs(dur - (Number(cur.duration) || 0)) > 0.04) { cur.duration = dur; dirty = true; }
    if (dirty) cur.updatedAt = Date.now();
  }

  tabClosed(tabId) {
    if (this.current && this.current.tabId === tabId) {
      // Keep `last` so the empty panel can still offer to resume the track in its service.
      this.current = null;
      this.emit('changed');
    }
  }

  clear() { this.current = null; this.emit('changed'); }

  state() {
    return {
      enabled: this.enabled,
      current: this.current ? { ...this.current } : null,
      last: this.last ? { ...this.last } : null,
      lastService: this.lastService || (this.last && this.last.service) || '',
      volume: this.volume,
      services: MUSIC_SERVICES.map((s) => ({ id: s.id, url: s.url }))
    };
  }

  _controller() {
    try { return this.ctx.windowManager && this.ctx.windowManager.getControllerForContext(this.ctx); } catch (_) { return null; }
  }

  /** Existing tab for the request: explicit tabId → tab owning `current` → any tab of the service. */
  _findTab(tabId, service) {
    const controller = this._controller();
    if (!controller) return null;
    let tabs = [];
    try { tabs = controller.tabs.all() || []; } catch (_) { tabs = []; }
    if (tabId) { const t = tabs.find((x) => x.id === tabId); if (t) return t; }
    if (this.current && this.current.tabId) {
      const t = tabs.find((x) => x.id === this.current.tabId);
      if (t) return t;
    }
    const want = service || (this.current && this.current.service) || this.lastService || '';
    if (want) { const t = tabs.find((x) => detectService(x.url) === want); if (t) return t; }
    return null;
  }

  _ensureTabView(tab) {
    if (!tab) return;
    try {
      if (tab.asleep) {
        const controller = this._controller();
        if (controller && controller.tabs && typeof controller.tabs.wake === 'function') controller.tabs.wake(tab.id);
        else tab.asleep = false;
      }
    } catch (_) {}
    try { if (typeof tab.ensureView === 'function') tab.ensureView(); } catch (_) {}
  }

  /** Put the previously active tab back after a background music command temporarily showed the service tab. */
  _restoreActive(previousActiveId, tabId) {
    if (!previousActiveId) return;
    try {
      const controller = this._controller();
      const tabs = controller && controller.tabs;
      if (!tabs || typeof tabs.activate !== 'function') return;
      const active = tabs.active;
      if (!active || active.id !== tabId) return; // the user already switched somewhere else themselves
      if (typeof tabs.get === 'function' && !tabs.get(previousActiveId)) return;
      tabs.activate(previousActiveId);
    } catch (_) {}
  }

  /**
   * Resolve the tab to drive. With `create`, a closed music tab is reopened (remembered URL) and a sleeping
   * one is woken — this is what lets the panel start playback after its tab was closed. A hidden view that was
   * never shown has a 0×0 viewport (VK Music then renders its narrow "lite" layout without the desktop player),
   * so a freshly opened/woken service tab is shown while the command runs and the previous tab is restored
   * afterwards (`previousActiveId`).
   */
  _resolveTarget(tabId, service, { create = false } = {}) {
    let tab = this._findTab(tabId, service);
    let opened = false, previousActiveId = '', activeBefore = '';
    const controller = this._controller();
    try { const a = controller && controller.tabs && controller.tabs.active; activeBefore = a && a.id ? a.id : ''; } catch (_) {}
    if (!tab && create) {
      const want = service || (this.current && this.current.service) || this.lastService || '';
      const svc = MUSIC_SERVICES.find((s) => s.id === want);
      if (controller && svc) {
        let url = svc.url;
        try { if (this.lastService === want && this.lastUrl && detectService(this.lastUrl) === want) url = this.lastUrl; } catch (_) {}
        try { tab = controller.tabs.create({ url, active: false, background: true }); opened = true; } catch (_) { tab = null; }
      }
    }
    if (!tab) return { tab: null, opened: false, fresh: false, previousActiveId: '' };
    const wasAsleep = !!tab.asleep;
    const noView = !tab.wc || (tab.wc.isDestroyed && tab.wc.isDestroyed());
    if (opened) previousActiveId = activeBefore;
    else if ((wasAsleep || noView) && activeBefore && activeBefore !== tab.id) {
      try { if (controller && controller.tabs && typeof controller.tabs.activate === 'function') { controller.tabs.activate(tab.id); previousActiveId = activeBefore; } } catch (_) {}
    }
    this._ensureTabView(tab);
    return { tab, opened, fresh: opened || wasAsleep || noView, previousActiveId };
  }

  /** Trusted mouse press on VK's interactive seek slider (with a synthetic fallback left in command()). */
  async _vkSeekNative(tab, t, hintDur) {
    const wc = tab && tab.wc;
    if (!wc || typeof wc.sendInputEvent !== 'function') return null;
    let geom = null;
    try { geom = await wc.executeJavaScript(buildVkSeekGeometryScript(t, hintDur), true); } catch (_) { return null; }
    if (!geom || !geom.ok || !(geom.width > 0) || !Number.isFinite(geom.x) || !Number.isFinite(geom.y)) return null;
    const x = Math.round(geom.x), y = Math.round(geom.y);
    try {
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(geom.left + 2), y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseMove', x: x + 1, y, button: 'left' });
      wc.sendInputEvent({ type: 'mouseUp', x: x + 1, y, button: 'left', clickCount: 1 });
    } catch (_) { return null; }
    await new Promise((r) => { setTimeout(r, 260); });
    let chk = null;
    try { chk = await wc.executeJavaScript(buildVkSeekCheckScript(geom.ratio, t), true); } catch (_) { return null; }
    return chk && chk.ok ? { ok: true, via: 'vk-seek' } : null;
  }

  _scheduleRefresh(tab) {
    if (typeof this.probe !== 'function') return;
    for (const ms of [380, 1100, 2100, 3400]) {
      const timer = setTimeout(() => {
        this._timers.delete(timer);
        Promise.resolve().then(() => this.probe(tab)).catch(() => {});
      }, ms);
      if (timer.unref) timer.unref();
      this._timers.add(timer);
    }
  }

  async command(action, { tabId, service, value } = {}) {
    if (!this.enabled) return { ok: false, error: this._t('music.errorDisabled') };
    if (!['playpause', 'next', 'prev', 'volume', 'seek'].includes(action)) return { ok: false, error: this._t('music.errorUnknown') };
    const wantService = service || (this.current && this.current.service) || this.lastService || '';

    // Volume is stored even without an open service tab: the saved level is applied on the next command
    // that opens a tab and re-applied by the page probe to new media elements.
    if (action === 'volume') {
      const vol = Number(value);
      if (!Number.isFinite(vol)) return { ok: false, error: this._t('music.errorVolume') };
      const v = Math.max(0, Math.min(1, vol));
      const changed = !this._volumeSet || this.volume !== v;
      this.volume = v;
      this._volumeSet = true;
      const { tab, previousActiveId } = this._resolveTarget(tabId, wantService, { create: false });
      let via = '', applied = false;
      if (tab && tab.wc && !(tab.wc.isDestroyed && tab.wc.isDestroyed())) {
        try {
          const raw = await tab.wc.executeJavaScript(buildControlScript('volume', v), true);
          applied = !!(raw && raw.ok);
          via = (raw && raw.via) || '';
        } catch (_) {}
      }
      if (tab) this._restoreActive(previousActiveId, tab.id);
      if (changed) this.emit('changed');
      return { ok: true, via, applied, stored: true };
    }

    let seekT = NaN;
    if (action === 'seek') {
      seekT = Number(value);
      if (!Number.isFinite(seekT)) return { ok: false, error: this._t('music.errorNoControl') };
    }
    const { tab, opened, fresh, previousActiveId } = this._resolveTarget(tabId, wantService, { create: true });
    if (!tab || !tab.wc || (tab.wc.isDestroyed && tab.wc.isDestroyed())) return { ok: false, error: this._t('music.errorNoTab') };
    const restore = () => this._restoreActive(previousActiveId, tab.id);

    const cur0 = this.current && this.current.tabId === tab.id ? this.current : null;
    let payloadValue = value;
    if (action === 'seek') payloadValue = { t: seekT, d: cur0 && cur0.duration > 0 ? cur0.duration : 0 };

    // A freshly opened/woken service tab needs time to boot its SPA player: retry the control script
    // (and apply the saved volume before the first successful action).
    let raw = null, lastErr = null;
    let volPending = opened && this._volumeSet;
    const attempts = fresh ? 14 : (action === 'playpause' ? 2 : 1);
    const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
    const isVkTab = detectService(tab.url) === 'vk';
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await pause(450);
      if (volPending) {
        try {
          const vr = await tab.wc.executeJavaScript(buildControlScript('volume', this.volume), true);
          if (vr && vr.ok) volPending = false;
        } catch (_) {}
      }
      if (action === 'seek' && isVkTab) {
        // VK needs a trusted press for seeking: real mouse input first, DOM-event fallback below.
        const native = await this._vkSeekNative(tab, seekT, payloadValue.d);
        if (native) { raw = native; lastErr = null; break; }
      }
      try { raw = await tab.wc.executeJavaScript(buildControlScript(action, payloadValue), true); lastErr = null; }
      catch (err) { raw = null; lastErr = err; }
      if (raw && raw.ok) break;
    }

    if (!raw || !raw.ok) {
      if (volPending) { try { await tab.wc.executeJavaScript(buildControlScript('volume', this.volume), true); } catch (_) {} }
      restore();
      if (lastErr && !raw) return { ok: false, error: this._t('music.errorPage', { error: lastErr.message }) };
      return { ok: false, error: this._t('music.errorNoControl') };
    }
    if (opened && this._volumeSet && volPending) { try { await tab.wc.executeJavaScript(buildControlScript('volume', this.volume), true); } catch (_) {} }

    const cur = this.current && this.current.tabId === tab.id ? this.current : null;
    if (action === 'seek' && cur) {
      cur.position = Math.max(0, Number(value) || 0);
      cur.updatedAt = Date.now();
      this.emit('changed');
    } else if (action === 'playpause' && cur) {
      // Optimistic UI update until the site reports the new playback state.
      cur.playing = !cur.playing;
      cur.updatedAt = Date.now();
      this.emit('changed');
    }
    this._scheduleRefresh(tab);
    restore();
    return { ok: true, via: raw.via || '' };
  }
}

module.exports = { MusicService, MUSIC_SERVICES, MUSIC_PROBE, detectService, buildControlScript, buildProbeScript, buildVkSeekGeometryScript, buildVkSeekCheckScript };
