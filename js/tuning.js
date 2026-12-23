/* Every constant in the game lives here and nowhere else.
   This file is deliberately data-only: the Luau port reads the same
   numbers, so nothing in it may reference the DOM, the clock or Math. */
export const TUNING = {

  /* ---- rider + bike physics (SI units) ---- */
  mass:              95,     // kg, rider + a heavy e-bike
  crr:            0.009,     // rolling resistance, cold tarmac
  cda:             0.50,     // upright commuter, hands low
  airDensity:      1.33,     // cold air is denser, so drag is worse
  gravity:         9.81,
  minSpeed:        0.45,     // m/s floor, keeps the drive-force term finite

  /* ---- rhythm (carried over from Phase 0, validated) ---- */
  bandLow:           62,     // rpm
  bandHigh:          92,
  onWindow:        0.08,     // within 8% of expected = "on"
  smoothTol:       0.38,     // timing error that scores zero smoothness
  smoothAlpha:     0.30,
  lockAlpha:       0.22,     // beat follows ordinary jitter slowly
  rampStrokes:        2,     // same-direction errors that mean "deliberate"
  rampAlpha:       0.60,     // beat follows a deliberate change fast
  coastHoldMs:      120,
  forgiveWindow:   0.25,
  warmupStrokes:      4,
  riderPeakW:       210,     // watts at perfect smoothness, at reference cadence
  smoothFloor:     0.35,     // fraction of power you keep with zero smoothness
  gearRatio:        4.0,     // metres of road per crank revolution
  forceFloor:      0.55,     // share of peak force you keep with zero smoothness
  smoothEffFloor:  0.65,     // sloppy pedalling wastes metabolic effort
  effCurve: [[0,0.50],[40,0.55],[62,1.0],[92,1.0],[125,0.68],[200,0.68]],

  /* ---- assist ---- */
  assistMax:          3,
  assistWatts: [0, 35, 75, 130],
  assistCutoff:     8.9,     // m/s (32 km/h) — the motor stops helping above this
  assistFade:       1.2,     // m/s of taper below the cutoff

  /* ---- battery: a cold, old, half-charged pack ---- */
  batteryStart:      45,     // percent
  batteryWh:         45,     // usable watt-hours at full charge
  gripWatts:         55,
  lightWatts:         9,
  batteryColdPct:  0.03,     // extra drain per degree below freezing

  /* ---- warmth: 0-100, shown as a core reading from 34.0 to 37.0 C ----
     Not physiological: a real core takes an hour to shift a degree.
     This is a 90-second budget wearing a thermometer's clothes. */
  warmthStart:       62,
  warmthPerWatt:  0.0029,    // points per second per net watt
  restingHeatW:      85,
  metabolicEff:    0.22,     // cycling efficiency; the rest is waste heat
  lossCoef:         8.5,
  windChillK:      0.42,     // loss multiplier per sqrt(m/s) of apparent wind
  wetnessPenalty:  0.55,     // insulation lost at 100 wetness
  gripHeatW:         60,     // warmth-equivalent of heated grips
  shiverBelow:       38,     // warmth at which shivering starts
  shiverEnergy:    0.35,     // extra energy drain per second while shivering
  shiverHeatW:      120,     // shivering is heat production: it buys you time,
                             // and charges your legs for it
  coldPowerFloor:  0.55,     // worst multiplier on rider power when frozen
  coldPowerBelow:    40,

  /* ---- energy: 0-100 ---- */
  energyStart:      100,
  energyPerWatt: 0.00033,    // points per second per watt of METABOLIC draw
  recoverBelowW:     60,
  recoverRate:     0.22,     // points per second, scaled by warmth
  energyPowerBelow:  20,     // below this, max rider power falls off
  energyPowerFloor: 0.25,

  /* ---- sweat: 0-100, the ceiling on pedalling for warmth ---- */
  sweatThresholdW:  160,
  sweatRate:     0.0090,     // wetness points per second per watt over the threshold
  dryRate:         0.035,    // per second, only when cool-headed and warm
  dryNeedsWarmth:    45,

  /* ---- environment ---- */
  ambientStart:      -4,     // C
  duskRate:       0.012,     // degrees lost per second as the light goes
  gustPeriod:       2.4,     // seconds between gust re-rolls
  gustAmp:          2.6      // m/s
};

/* A route is data. Phase 2 adds more of these and a junction picker. */
export const ROUTE = [
  {
    name: 'Mill Road',
    metres: 480,
    grade: 0,
    exposure: 0.65,                        // terraces, but open at the junctions
    windAt: [[0, 2.0], [0.5, 3.5], [1.0, 4.5]]
  },
  {
    name: 'Harbour causeway',
    metres: 550,
    grade: 0,
    exposure: 0.92,                        // nothing between you and the water
    windAt: [[0, 2.5], [0.30, 4.5], [0.62, 7.0], [1.0, 5.0]]
  },
  {
    name: 'Riverside climb',
    metres: 420,
    grade: 0.030,                          // 3%, and it bites on an empty tank
    exposure: 0.70,
    windAt: [[0, 4.0], [0.45, 5.5], [1.0, 3.0]]
  }
];
