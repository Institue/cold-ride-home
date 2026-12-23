/* The simulation. Pure: every function here reads and writes the state
   object it is handed and touches nothing else — no DOM, no Date, no
   Math.random. Given the same seed and the same input log it produces
   the same run, every time, in any host. This is the file that ports. */
import { TUNING as T, ROUTE } from './tuning.js';

/* ---------- helpers ---------- */
export function lerpCurve(curve, x){
  for(let i=1;i<curve.length;i++){
    const [x0,y0]=curve[i-1], [x1,y1]=curve[i];
    if(x<=x1){
      const u=Math.min(1,Math.max(0,(x-x0)/(x1-x0)));
      return y0+(y1-y0)*(u*u*(3-2*u));
    }
  }
  return curve[curve.length-1][1];
}
function sampleAt(points, f){
  for(let i=1;i<points.length;i++){
    const [x0,y0]=points[i-1], [x1,y1]=points[i];
    if(f<=x1){
      const u=(f-x0)/(x1-x0||1);
      return y0+(y1-y0)*u;
    }
  }
  return points[points.length-1][1];
}
const clamp=(v,a,b)=>v<a?a:v>b?b:v;

/* Seeded PRNG, so gusts are reproducible. */
function rng(S){ S.seed=(S.seed*1103515245+12345)&0x7fffffff; return S.seed/0x7fffffff; }

/* ---------- state ---------- */
export function newState(seed, segmentIndex){
  const seg = ROUTE[segmentIndex||0];
  return {
    seed: seed||12345,
    segIndex: segmentIndex||0, seg,
    phase:'warmup',                 // warmup -> riding -> done
    outcome:null,                   // 'arrived' | 'hypothermia' | 'quit'
    t:0, rideT:0,

    /* rhythm */
    nextFoot:'L', lastStroke:null, expected:null, nextBeat:null,
    signRun:0, smoothPreRun:0, pendingErr:false,
    smoothness:0, cadence:0, cadenceShown:0, verdict:null,
    strokes:0, dead:0, streak:0, bestStreak:0, shifts:0, cleanStrokes:0,
    errs:[], beatFlash:false,

    /* bike */
    speed:0, distance:0, riderW:0, riderTargetW:0, motorW:0,

    /* resources */
    warmth:T.warmthStart, energy:T.energyStart,
    battery:T.batteryStart, wetness:0,

    /* inputs */
    coasting:false, assist:1, gripsOn:true, heatNet:0, metabolicW:0, struggling:false, shivering:false,

    /* environment */
    ambient:T.ambientStart, wind:0, gust:0, gustTarget:0, gustTimer:0,
    apparentWind:0,

    /* bookkeeping for the end card */
    coastTime:0, lowWarmth:T.warmthStart, peakWetness:0, batteryUsed:0,
    deadStamp:null
  };
}

/* ---------- input verbs ---------- */
export function coastOn(S, t){
  if(S.coasting || S.phase==='done') return;
  if(S.deadStamp!==null && t-S.deadStamp < T.forgiveWindow){
    S.dead=Math.max(0,S.dead-1); S.deadStamp=null;
  }
  if(S.lastStroke!==null && t-S.lastStroke < T.forgiveWindow && S.errs.length) S.errs.pop();
  S.coasting=true; S.signRun=0;
  S.expected=null; S.nextBeat=null; S.lastStroke=null;
  S.verdict={kind:'coast', ms:0};
}
export function coastOff(S){
  if(!S.coasting) return;
  S.coasting=false;
  S.expected=null; S.lastStroke=null;      // no interval spans a coast
  S.verdict={kind:'set', ms:0};
}
export function setAssist(S, delta){
  S.assist = clamp(S.assist+delta, 0, T.assistMax);
}
export function toggleGrips(S){ S.gripsOn = !S.gripsOn; }

/* ---------- rhythm ----------
   Scores execution within whatever tempo the player chose. It never
   judges the choice of tempo, and it suspends while they are not
   pedalling. Every strategic cost belongs to step(), not to this. */
export function stroke(S, side, t){
  if(S.phase==='done' || S.coasting) return 'ignored';

  if(side!==S.nextFoot){
    S.dead++; S.streak=0; S.cleanStrokes=0; S.signRun=0;
    S.riderTargetW*=0.45; S.deadStamp=t;
    S.verdict={kind:'dead', ms:0};
    return 'dead';
  }
  S.nextFoot = side==='L' ? 'R' : 'L';

  if(S.lastStroke===null){
    S.lastStroke=t; S.strokes++; S.cleanStrokes++;
    S.verdict={kind:'set', ms:0};
    return 'first';
  }

  const interval = t - S.lastStroke;
  if(interval < 0.05) return 'stroke';
  S.lastStroke=t; S.strokes++; S.streak++; S.cleanStrokes++;
  if(S.streak>S.bestStreak) S.bestStreak=S.streak;
  S.cadence = 30/interval;

  if(S.expected===null){
    S.expected=interval;
    S.verdict={kind:'set', ms:0};
  }else{
    const exp0=S.expected;
    const err=(interval-exp0)/exp0;
    const ms=Math.round((interval-exp0)*1000);
    const big=Math.abs(err)>onWindowNow(S);
    const sg=err<0?-1:1;

    if(big){
      if(S.signRun!==0 && Math.sign(S.signRun)===sg){ S.signRun+=sg; }
      else { S.signRun=sg; S.smoothPreRun=S.smoothness; S.pendingErr=true; }
    }else{
      if(S.signRun>0) S.signRun--; else if(S.signRun<0) S.signRun++;
      S.pendingErr=false;
    }

    if(Math.abs(S.signRun) >= T.rampStrokes){
      if(S.pendingErr){
        S.smoothness=S.smoothPreRun;
        if(S.errs.length) S.errs.pop();
        S.pendingErr=false;
      }
      S.expected += (interval-exp0)*T.rampAlpha;
      if(Math.abs(S.signRun)===T.rampStrokes) S.shifts++;
      S.verdict={kind:'shift', ms};
    }else{
      S.errs.push(err);
      const q=Math.max(0,1-Math.abs(err)/T.smoothTol);
      S.smoothness += (q-S.smoothness)*T.smoothAlpha;
      S.expected   += (interval-exp0)*T.lockAlpha;
      S.verdict={kind: big ? (err<0?'early':'late') : 'on', ms};
    }
  }

  S.nextBeat = t + S.expected;

  /* Rider power is not something the thumbs produce — it is what the road
     demands. Your tap rate picks a cadence, the gear turns that into a road
     speed, and holding that speed costs whatever it costs against rolling
     resistance, the wind and the hill. The motor pays part of the bill and
     you pay the rest. So switching assist off does not slow you down: it
     hands you the whole bill, which is more effort, more heat, and a
     battery you are no longer spending. */
  S.riderTargetW = riderDemand(S);

  if(S.phase==='warmup' && S.cleanStrokes >= T.warmupStrokes){
    S.phase='riding';
    S.errs.length=0; S.shifts=0; S.dead=0;
  }
  return 'stroke';
}

/* Watts needed to hold the speed this cadence is asking for, minus
   whatever the motor is covering, capped by what the body can deliver. */
export function riderDemand(S){
  const target = S.cadence/60*T.gearRatio;
  const need = T.crr*T.mass*T.gravity*target
             + 0.5*T.airDensity*T.cda*Math.pow(target+S.wind,2)*target
             + T.mass*T.gravity*S.seg.grade*target;
  const demand = Math.max(0, need - S.motorW);
  const cap = riderCapacity(S);
  S.struggling = demand > cap*1.02;
  return Math.min(demand, cap);
}
export function riderCapacity(S){
  const force = T.forceFloor + (1-T.forceFloor)*S.smoothness;
  return T.riderPeakW * force * lerpCurve(T.effCurve, S.cadence) * bodyFactor(S);
}
/* Total body draw. Ragged pedalling wastes effort: more fuel burnt and
   more waste heat for the same watts reaching the road. */
export function metabolicDraw(S){
  const smoothEff = T.smoothEffFloor + (1-T.smoothEffFloor)*S.smoothness;
  return S.riderW/(T.metabolicEff*smoothEff);
}

/* Cold hands tighten the timing window. A small preview of Phase 3,
   where the resources attack the controls rather than just a number. */
export function onWindowNow(S){
  if(S.warmth >= T.shiverBelow) return T.onWindow;
  return T.onWindow*(0.62 + 0.38*(S.warmth/T.shiverBelow));
}

/* How much of the rider's output the body can actually produce. */
export function bodyFactor(S){
  const cold = S.warmth >= T.coldPowerBelow ? 1
    : T.coldPowerFloor + (1-T.coldPowerFloor)*(S.warmth/T.coldPowerBelow);
  const spent = S.energy >= T.energyPowerBelow ? 1
    : T.energyPowerFloor + (1-T.energyPowerFloor)*(S.energy/T.energyPowerBelow);
  return clamp(cold,0,1)*clamp(spent,0,1);
}

/* ---------- the world ---------- */
export function step(S, dt){
  if(S.phase==='done') return;
  S.t += dt;
  if(S.phase!=='riding'){ settleRhythm(S, dt); return; }
  S.rideT += dt;
  if(S.coasting) S.coastTime += dt;

  /* --- environment --- */
  S.ambient -= T.duskRate*dt;
  S.gustTimer -= dt;
  if(S.gustTimer<=0){
    S.gustTimer = T.gustPeriod;
    S.gustTarget = (rng(S)*2-1)*T.gustAmp;
  }
  S.gust += (S.gustTarget-S.gust)*(1-Math.exp(-dt/0.8));
  const frac = clamp(S.distance/S.seg.metres, 0, 1);
  S.wind = Math.max(0, sampleAt(S.seg.windAt, frac) + S.gust);

  /* --- power --- */
  settleRhythm(S, dt);

  /* The motor tapers out at the legal cutoff, so dumping battery at
     speed buys nothing — which is also what stops assist dominating. */
  let motorWant = 0;
  if(S.battery>0){
    const taper = clamp((T.assistCutoff-S.speed)/T.assistFade, 0, 1);
    motorWant = T.assistWatts[S.assist]*taper;
  }
  S.motorW = motorWant;

  if(!S.coasting) S.riderTargetW = riderDemand(S);
  S.riderW += (S.riderTargetW - S.riderW)*(1-Math.exp(-dt/0.22));
  if(S.coasting){ S.riderW *= Math.exp(-dt/0.30); S.struggling=false; }

  /* --- motion --- */
  const v = Math.max(S.speed, T.minSpeed);
  const drive  = (S.riderW + S.motorW)/v;
  const roll   = T.crr*T.mass*T.gravity;
  const air    = 0.5*T.airDensity*T.cda*Math.pow(S.speed+S.wind, 2);
  const slope  = T.mass*T.gravity*S.seg.grade;
  S.speed = Math.max(0, S.speed + (drive-roll-air-slope)/T.mass*dt);
  S.distance += S.speed*dt;
  S.apparentWind = S.speed + S.wind;

  /* --- warmth ---
     Heat in is metabolic waste plus the grips. Heat out scales with the
     gap to ambient, how exposed you are, the square root of apparent
     wind, and how wet you have made your own insulation. */
  /* Shivering is not just a status: it is involuntary heat production.
     It puts a floor under the death spiral and bills your legs for it,
     which turns freezing from a cliff into a loan against your energy. */
  S.shivering = S.warmth < T.shiverBelow;
  const shiverHeat = S.shivering
    ? T.shiverHeatW*(1 - S.warmth/T.shiverBelow)
    : 0;
  S.metabolicW = metabolicDraw(S);
  const heatIn = T.restingHeatW
    + (S.metabolicW - S.riderW)
    + shiverHeat
    + (S.gripsOn && S.battery>0 ? T.gripHeatW : 0);
  const insulation = Math.max(0.3, 1 - T.wetnessPenalty*(S.wetness/100));
  const windFactor = 1 + T.windChillK*Math.sqrt(Math.max(0,S.apparentWind));
  const gap = Math.max(0, 37 - S.ambient);
  const heatOut = gap*S.seg.exposure*windFactor*T.lossCoef/insulation;
  S.heatNet = heatIn - heatOut;
  S.warmth = clamp(S.warmth + S.heatNet*T.warmthPerWatt*dt, 0, 100);
  if(S.warmth < S.lowWarmth) S.lowWarmth = S.warmth;

  /* --- energy --- */
  S.energy -= S.metabolicW*T.energyPerWatt*dt;
  if(S.riderW < T.recoverBelowW){
    S.energy += T.recoverRate*(S.warmth/100)*dt;
  }
  if(S.shivering) S.energy -= T.shiverEnergy*(1 - S.warmth/T.shiverBelow)*dt;
  S.energy = clamp(S.energy, 0, 100);

  /* --- battery --- */
  const coldMul = 1 + T.batteryColdPct*Math.max(0, -S.ambient);
  const draw = (S.motorW + (S.gripsOn?T.gripWatts:0) + T.lightWatts)*coldMul;
  const pctPerSec = draw/3600/T.batteryWh*100;
  const before = S.battery;
  S.battery = clamp(S.battery - pctPerSec*dt, 0, 100);
  S.batteryUsed += before - S.battery;

  /* --- sweat: the ceiling on pedalling your way warm --- */
  if(S.riderW > T.sweatThresholdW){
    S.wetness += (S.riderW-T.sweatThresholdW)*T.sweatRate*dt;
  }else if(S.warmth > T.dryNeedsWarmth){
    S.wetness -= T.dryRate*dt;
  }
  S.wetness = clamp(S.wetness, 0, 100);
  if(S.wetness > S.peakWetness) S.peakWetness = S.wetness;

  /* --- end conditions --- */
  if(S.distance >= S.seg.metres){ S.distance=S.seg.metres; S.phase='done'; S.outcome='arrived'; }
  else if(S.warmth <= 0){ S.phase='done'; S.outcome='hypothermia'; }
}

/* Cadence and beat upkeep, shared by warmup and riding. */
function settleRhythm(S, dt){
  if(S.coasting){
    S.cadence *= Math.exp(-dt/0.9);
  }else if(S.lastStroke!==null){
    const since=S.t-S.lastStroke;
    if(since>0) S.cadence=Math.min(S.cadence, 30/since);
  }
  S.cadenceShown += (S.cadence-S.cadenceShown)*(1-Math.exp(-dt/0.11));

  if(!S.coasting && S.lastStroke!==null && S.expected && S.t-S.lastStroke > S.expected*1.9){
    S.riderTargetW *= Math.exp(-dt/0.4);
  }
  S.beatFlash=false;
  if(!S.coasting && S.expected && S.nextBeat!==null && S.t>=S.nextBeat){
    S.beatFlash=true; S.nextBeat += S.expected;
  }
}

/* Derived readouts the UI wants but the sim should not store. */
export const readout = {
  coreC: S => (34 + 3*S.warmth/100),
  kmh:   S => S.speed*3.6,
  toGo:  S => Math.max(0, S.seg.metres - S.distance),
  shivering: S => !!S.shivering,
  /* points of warmth per second, the number the HUD arrow shows */
  warmthRate: S => S.heatNet*T.warmthPerWatt,
  sweating:  S => S.riderW > T.sweatThresholdW
};
