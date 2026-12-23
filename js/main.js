/* Host side: input, rendering, the fixed-timestep driver and route
   progression. Everything here is replaceable — none of it ports. */
import { TUNING as T, ROUTE } from './tuning.js';
import { newState, step, stroke, coastOn, coastOff, setAssist, toggleGrips, readout } from './sim.js';

const DT = 1/60;
const $ = id => document.getElementById(id);

let S, carry = null, segIndex = 0, acc = 0, lastFrame = 0, ended = false;
let runLog = [];                          // one entry per segment, for the summary

const el = {
  segname:$('segname'), segno:$('segno'), ambient:$('ambient'), togo:$('togo'), prog:$('prog'),
  speed:$('speed'), cadence:$('cadence'), wind:$('wind'),
  verdict:$('verdict'), hint:$('hint'), chipShiver:$('chipShiver'), chipSweat:$('chipSweat'), chipStrain:$('chipStrain'),
  warmF:$('warmF'), warmV:$('warmV'), warmTrend:$('warmTrend'), enF:$('enF'), enV:$('enV'),
  battF:$('battF'), battV:$('battV'), wetF:$('wetF'), wetV:$('wetV'),
  feet:$('feet'), footL:$('footL'), footR:$('footR'),
  pedalL:$('pedalL'), pedalR:$('pedalR'), tGrips:$('tGrips'),
  startCard:$('startCard'), segCard:$('segCard'), endCard:$('endCard'),
  segTitle:$('segTitle'), segSheet:$('segSheet'), segNote:$('segNote'),
  endTitle:$('endTitle'), endSheet:$('endSheet'), endNote:$('endNote')
};

/* ---- audio ---- */
let ac=null, soundOn=true, metroOn=true;
function tone(f,g,d,type){
  if(!soundOn||!ac) return;
  try{
    const o=ac.createOscillator(), gn=ac.createGain();
    o.type=type||'square'; o.frequency.value=f;
    gn.gain.setValueAtTime(g, ac.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime+d);
    o.connect(gn); gn.connect(ac.destination); o.start(); o.stop(ac.currentTime+d+0.01);
  }catch(e){}
}
function wakeAudio(){ if(!ac){ try{ ac=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ ac=null; } } }
function buzz(ms){ try{ navigator.vibrate && navigator.vibrate(ms); }catch(e){} }

/* ---- input: taps fire instantly, holds are read by duration ---- */
let downL=false, downR=false, coastTimer=null;
function flash(e,c,ms){ e.classList.add(c); setTimeout(()=>e.classList.remove(c), ms||80); }

function fireStroke(side){
  const p = side==='L'?el.pedalL:el.pedalR, f = side==='L'?el.footL:el.footR;
  const r = stroke(S, side, S.t);
  if(r==='dead'){ flash(p,'dead',150); tone(140,.22,.08); buzz(42); return; }
  if(r==='ignored') return;
  flash(p,'down'); flash(f,'hit');
  const k=S.verdict&&S.verdict.kind;
  tone(k==='early'?1180:k==='late'?620:k==='shift'?780:880, .13, .04);
  buzz(8);
}
function onDown(side){
  wakeAudio();
  if(side==='L') downL=true; else downR=true;
  if(S.coasting){
    setAssist(S, side==='L'?-1:1);
    tone(side==='L'?380:660, .1, .05, 'triangle'); buzz(10);
    return;
  }
  if(downL&&downR&&!coastTimer){
    coastTimer=setTimeout(()=>{ coastTimer=null; coastOn(S,S.t); }, T.coastHoldMs);
  }
  fireStroke(side);
}
function onUp(side){
  if(side==='L') downL=false; else downR=false;
  if(coastTimer && !(downL&&downR)){ clearTimeout(coastTimer); coastTimer=null; }
  if(S.coasting && !downL && !downR) coastOff(S);
}
for(const [p,side] of [[el.pedalL,'L'],[el.pedalR,'R']]){
  p.addEventListener('pointerdown', e=>{ e.preventDefault(); p.setPointerCapture?.(e.pointerId); onDown(side); });
  p.addEventListener('pointerup',   e=>{ e.preventDefault(); onUp(side); });
  p.addEventListener('pointercancel', ()=>onUp(side));
  p.addEventListener('contextmenu', e=>e.preventDefault());
}
addEventListener('keydown', e=>{
  if(e.repeat) return;
  const k=e.key.toLowerCase();
  if(k==='arrowleft'||k==='a'){ e.preventDefault(); onDown('L'); }
  else if(k==='arrowright'||k==='l'){ e.preventDefault(); onDown('R'); }
  else if(k==='g'){ toggleGrips(S); syncGrips(); }
});
addEventListener('keyup', e=>{
  const k=e.key.toLowerCase();
  if(k==='arrowleft'||k==='a') onUp('L');
  else if(k==='arrowright'||k==='l') onUp('R');
});

function syncGrips(){ el.tGrips.setAttribute('aria-pressed', String(!!S.gripsOn)); }
el.tGrips.addEventListener('click', ()=>{ toggleGrips(S); syncGrips(); wakeAudio(); });
$('tBeat').addEventListener('click', e=>{ metroOn=!metroOn; e.currentTarget.setAttribute('aria-pressed',String(metroOn)); wakeAudio(); });
$('tSound').addEventListener('click', e=>{ soundOn=!soundOn; e.currentTarget.setAttribute('aria-pressed',String(soundOn)); wakeAudio(); });

/* ---- render ---- */
const LABEL={on:'On',early:'Early',late:'Late'};
function pct(v){ return Math.max(0,Math.min(100,v))+'%'; }

function render(){
  el.segname.textContent = S.seg.name;
  el.segno.textContent   = 'Leg '+(segIndex+1)+'/'+ROUTE.length;
  el.ambient.textContent = S.ambient.toFixed(1)+'\u00B0C';
  el.togo.textContent    = Math.round(readout.toGo(S))+' m to go';
  el.prog.style.width    = pct(S.distance/S.seg.metres*100);

  el.speed.textContent = readout.kmh(S).toFixed(1);
  el.speed.classList.toggle('coast', S.coasting);
  const c = S.cadenceShown;
  el.cadence.textContent = Math.round(c);
  el.cadence.classList.toggle('inband', !S.coasting && c>=T.bandLow && c<=T.bandHigh);
  el.wind.textContent = S.apparentWind.toFixed(1);
  el.wind.classList.toggle('gale', S.apparentWind>11);

  el.footL.classList.toggle('next', S.nextFoot==='L' && !S.coasting);
  el.footR.classList.toggle('next', S.nextFoot==='R' && !S.coasting);
  el.pedalL.classList.toggle('armed', S.nextFoot==='L' && !S.coasting && S.phase!=='done');
  el.pedalR.classList.toggle('armed', S.nextFoot==='R' && !S.coasting && S.phase!=='done');
  el.pedalL.classList.toggle('coast', S.coasting);
  el.pedalR.classList.toggle('coast', S.coasting);

  const v=S.verdict;
  el.verdict.className='pill'+(S.coasting?' coast':v?' '+v.kind:'');
  el.verdict.textContent =
      S.coasting       ? 'Coasting'
    : !v               ? 'Ready'
    : v.kind==='dead'  ? 'Dead stroke'
    : v.kind==='set'   ? 'Locked'
    : v.kind==='shift' ? 'Tempo '+(v.ms<0?'up':'down')
    : LABEL[v.kind]+'  '+(v.ms>0?'+':'')+v.ms+'ms';
  el.hint.textContent =
      S.coasting            ? 'Assist '+S.assist+' \u2014 tap L/R to change, release to pedal'
    : S.phase==='warmup'    ? 'Pedal to set off'
    : v&&v.kind==='dead'    ? 'Wrong foot'
    : v&&v.kind==='shift'   ? 'Deliberate change \u2014 free'
    : 'Assist '+S.assist+'  \u00B7  '+Math.round(S.riderW)+' W';

  el.chipShiver.classList.toggle('show', readout.shivering(S));
  el.chipSweat.classList.toggle('show', readout.sweating(S));
  el.chipStrain.classList.toggle('show', !!S.struggling && !S.coasting);

  el.warmF.style.width=pct(S.warmth);
  el.warmF.classList.toggle('low', S.warmth<T.shiverBelow);
  el.warmV.firstChild.nodeValue = readout.coreC(S).toFixed(1)+'\u00B0';
  const rate = readout.warmthRate(S);
  const rising = rate >= 0;
  el.warmTrend.className = S.phase==='riding' ? (rising?'up':'down') : '';
  el.warmTrend.textContent = S.phase==='riding'
    ? (rising?'\u2191':'\u2193')+Math.abs(rate).toFixed(2) : '';
  el.enF.style.width=pct(S.energy);
  el.enF.classList.toggle('low', S.energy<25);
  el.enV.textContent=Math.round(S.energy);
  el.battF.style.width=pct(S.battery);
  el.battF.classList.toggle('low', S.battery<12);
  el.battV.textContent=Math.round(S.battery)+'%';
  el.wetF.style.width=pct(S.wetness);
  el.wetV.textContent=Math.round(S.wetness);
}

/* ---- loop ---- */
function frame(){
  const now=performance.now()/1000;
  let d=now-lastFrame; lastFrame=now;
  if(d>0.25) d=0.25;
  acc+=d;
  while(acc>=DT){
    step(S,DT);
    if(S.beatFlash && metroOn && S.phase!=='done'){
      tone(500,.07,.035,'sine');
      el.feet.classList.add('beat');
      setTimeout(()=>el.feet.classList.remove('beat'),90);
    }
    acc-=DT;
  }
  render();
  if(S.phase==='done' && !ended){ ended=true; segmentOver(); }
  requestAnimationFrame(frame);
}

/* ---- route progression ---- */
function beginSegment(){
  S = newState(1337+segIndex*7, segIndex);
  if(carry){
    S.warmth=carry.warmth; S.energy=carry.energy; S.battery=carry.battery;
    S.wetness=carry.wetness; S.ambient=carry.ambient;
    S.assist=carry.assist; S.gripsOn=carry.gripsOn;
  }
  ended=false; downL=downR=false;
  if(coastTimer){ clearTimeout(coastTimer); coastTimer=null; }
  acc=0; lastFrame=performance.now()/1000;
  syncGrips();
  el.startCard.hidden=true; el.segCard.hidden=true; el.endCard.hidden=true;
  wakeAudio();
}
function snapshot(){
  return {warmth:S.warmth, energy:S.energy, battery:S.battery,
          wetness:S.wetness, ambient:S.ambient, assist:S.assist, gripsOn:S.gripsOn};
}
function grade(v,hi,mid){ return v>=hi?'good':v>=mid?'warn':'bad'; }

function segmentOver(){
  const total=S.strokes+S.dead;
  const onPct=S.errs.length?S.errs.filter(e=>Math.abs(e)<T.onWindow).length/S.errs.length*100:0;
  runLog.push({name:S.seg.name, t:S.rideT, outcome:S.outcome, warmth:S.warmth,
               energy:S.energy, battery:S.battery, wetness:S.wetness, onBeat:onPct});

  if(S.outcome==='hypothermia'){ runOver(false); return; }
  carry=snapshot();
  segIndex++;
  if(segIndex>=ROUTE.length){ runOver(true); return; }

  el.segTitle.textContent = S.seg.name+' cleared';
  el.segSheet.innerHTML = [
    ['Leg time', Math.round(S.rideT)+'s',''],
    ['On the beat', Math.round(onPct)+'%', grade(onPct,70,45)],
    ['Core', readout.coreC(S).toFixed(1)+'\u00B0C', grade(S.warmth,55,30)],
    ['Energy', Math.round(S.energy), grade(S.energy,50,25)],
    ['Battery', Math.round(S.battery)+'%', grade(S.battery,25,12)],
    ['Wet through', Math.round(S.wetness), S.wetness<25?'good':S.wetness<45?'warn':'bad']
  ].map(([k,v,g])=>`<div class="row"><span>${k}</span><b class="${g}">${v}</b></div>`).join('');
  const next=ROUTE[segIndex];
  el.segNote.textContent = `Next: ${next.name}, ${next.metres} m`
    + (next.exposure>0.8 ? ' \u2014 fully exposed.' : next.grade>0 ? ' \u2014 uphill.' : ' \u2014 sheltered.')
    + ` It is ${S.ambient.toFixed(1)}\u00B0C and dropping.`;
  el.segCard.hidden=false;
}

function runOver(arrived){
  const legs=runLog.length;
  const metres=runLog.reduce((a,r,i)=>a+(r.outcome==='arrived'?ROUTE[i].metres:0),0)
             + (arrived?0:S.distance);
  const time=runLog.reduce((a,r)=>a+r.t,0);
  const onAvg=runLog.reduce((a,r)=>a+r.onBeat,0)/Math.max(1,legs);

  el.endTitle.textContent = arrived ? 'You made it home' : 'Hypothermia';
  el.endTitle.className = arrived ? 'good' : 'bad';
  el.endSheet.innerHTML = [
    ['Legs cleared', (arrived?legs:legs-1)+'/'+ROUTE.length, arrived?'good':'bad'],
    ['Distance', Math.round(metres)+' m',''],
    ['Time out', Math.floor(time/60)+':'+String(Math.round(time%60)).padStart(2,'0'),''],
    ['On the beat', Math.round(onAvg)+'%', grade(onAvg,70,45)],
    ['Coldest', (34+3*S.lowWarmth/100).toFixed(1)+'\u00B0C', grade(S.lowWarmth,40,20)],
    ['Wettest', Math.round(S.peakWetness), S.peakWetness<30?'good':'warn'],
    ['Battery left', Math.round(S.battery)+'%',''],
    ['Energy left', Math.round(S.energy),'']
  ].map(([k,v,g])=>`<div class="row"><span>${k}</span><b class="${g}">${v}</b></div>`).join('');

  el.endNote.textContent = arrived
    ? 'Home. Note what you had left over — anything spare was a leg you could have ridden harder or warmer.'
    : S.peakWetness>40
      ? 'You soaked your base layer early and it never dried. Sweating hard in the cold removes the insulation you are relying on later.'
      : S.battery<6
        ? 'The pack died and took the grips with it. Propulsion, warmth and the light all come out of the same 45 Wh.'
        : 'You lost heat faster than you made it. Pedalling generates warmth; coasting in a headwind generates none.';
  el.endCard.hidden=false;
}

$('startBtn').addEventListener('click', ()=>{ segIndex=0; carry=null; runLog=[]; beginSegment(); });
$('nextBtn').addEventListener('click', beginSegment);
$('againBtn').addEventListener('click', ()=>{ segIndex=0; carry=null; runLog=[]; beginSegment(); });

/* ---- boot ---- */
S = newState(1337, 0);
render();
requestAnimationFrame(frame);
