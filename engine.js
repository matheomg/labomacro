/* =============================================
   ENGINE.JS — Motor del modelo macroeconómico
   Basado en FMM Cap. 7.5 (economía abierta,
   tipo de cambio fijo, flujos de capital)
   ============================================= */

const Engine = (() => {

  // ---------- BASE PARAMETERS ----------
  const BASE = {
    s: 0.2, delta: 0.6, alpha: 1.5, mu: 0.15,
    gamma: 5.0, i_star: 0.05, eps_a: 0.0,
    T: 0.15, GN: 0.10, Lg: 0.05,
    z0: 1.0, iL0: 0.08, R0: 0.50, Ms0: 0.55,
    YX0: 0.40, YN0: 0.35,
    // Dynamics
    adj_money: 3.5, adj_goods: 1.2, adj_bop: 2.5,
    sterilization: 0.0,
    // MM-NN-BB linear slopes (calibrated from model)
    mm_intercept: 0.02, mm_slope: 0.06,
    nn_intercept: 1.6, nn_slope: -5.0,
    bb_intercept: 0.5, bb_slope: 0.04,
  };

  // ---------- PARAMETER MODIFIERS PER BLOCK ----------
  const BLOCK_MODS = {
    shock: {
      rate_up:      { di_star: 0.035 },
      rate_down:    { di_star: -0.03 },
      deval_expect: { deps_a: 0.06 },
      export_fall:  { dYX: -0.15, dnn_int: -0.15 },
      sudden_stop:  { di_star: 0.06, deps_a: 0.08, gamma_mult: 0.25 },
      country_risk: { di_star: 0.04, deps_a: 0.035 },
    },
    regime: {
      fixed:            { sterilization: 0, regime_flag: 'fixed' },
      float:            { sterilization: 1.0, adj_bop: 0.3, adj_goods: 3.0, regime_flag: 'float' },
      managed:          { sterilization: 0.5, adj_goods: 2.0, regime_flag: 'managed' },
      dollarized:       { sterilization: 1.0, adj_bop: 0.1, adj_money: 1.5, regime_flag: 'dollar' },
      capital_controls: { gamma_mult: 0.15, regime_flag: 'controls' },
    },
    portfolio: {
      patient:     { gamma_mult: 0.3 },
      speculative: { gamma_mult: 2.0 },
      flight:      { gamma_mult: 1.8, deps_a: 0.03 },
      closed:      { gamma_mult: 0.1 },
      perfect:     { gamma_mult: 8.0 },
    },
    reserves: {
      one_to_one:     { sterilization: 0.0 },
      compensating:   { sterilization: 0.4 },
      active_steril:  { sterilization: 0.9 },
      limited_steril: { sterilization: 0.25 },
      no_emission:    { sterilization: 1.0, adj_money: 1.0 },
    },
    banking: {
      dependent:   { mu: 0.15, mm_slope: 0.07 },
      diversified: { mu: 0.10, mm_slope: 0.03 },
      shallow:     { mu: 0.30, mm_slope: 0.10, adj_money: 2.0 },
      liquid:      { mu: 0.08, mm_slope: 0.04 },
      fragile:     { mu: 0.25, mm_slope: 0.12, adj_money: 4.5 },
    },
    production: {
      tradable:    { delta: 0.4, nn_slope: -3.5 },
      nontradable: { delta: 0.8, nn_slope: -7.0 },
      import_dep:  { delta: 0.55, nn_slope: -5.0 },
      primary:     { delta: 0.35, nn_slope: -3.0 },
      industrial:  { delta: 0.5, nn_slope: -6.0, adj_goods: 1.8 },
    },
    vulnerability: {
      low:             { vuln_mult: 1.0 },
      currency:        { vuln_mult: 1.8, deps_a: 0.02 },
      maturity:        { vuln_mult: 1.5, adj_money: 4.0 },
      procyclical:     { vuln_mult: 2.0, mm_slope: 0.10 },
      endogenous_risk: { vuln_mult: 2.2, deps_a: 0.02, di_star: 0.01 },
    },
    policy: {
      none:         {},
      sterilize:    { sterilization: 0.85 },
      fiscal:       { dGN: -0.05, dnn_int: 0.12 },
      cap_controls: { gamma_mult: 0.2 },
      reserves_acc: { dR: 0.1, sterilization: 0.3 },
      credit_exp:   { mu: 0.08, mm_slope: 0.035 },
    },
  };

  // ---------- SCENARIOS (preset combinations) ----------
  const SCENARIOS = {
    vulnerable: {
      label: 'Emergente vulnerable',
      shock: 'rate_up', regime: 'fixed', portfolio: 'speculative',
      reserves: 'one_to_one', banking: 'dependent', production: 'import_dep',
      vulnerability: 'currency', policy: 'none',
      trajectoryType: 'contractionary',
    },
    buffers: {
      label: 'Con amortiguadores',
      shock: 'rate_up', regime: 'managed', portfolio: 'patient',
      reserves: 'active_steril', banking: 'liquid', production: 'industrial',
      vulnerability: 'low', policy: 'reserves_acc',
      trajectoryType: 'damped',
    },
    boom: {
      label: 'Boom financiero',
      shock: 'rate_down', regime: 'fixed', portfolio: 'speculative',
      reserves: 'one_to_one', banking: 'fragile', production: 'nontradable',
      vulnerability: 'procyclical', policy: 'none',
      trajectoryType: 'expansionary',
    },
    sudden_stop: {
      label: 'Sudden stop',
      shock: 'sudden_stop', regime: 'fixed', portfolio: 'speculative',
      reserves: 'one_to_one', banking: 'fragile', production: 'primary',
      vulnerability: 'currency', policy: 'none',
      trajectoryType: 'spiral',
    },
    dollarized: {
      label: 'Dolarización',
      shock: 'rate_up', regime: 'dollarized', portfolio: 'patient',
      reserves: 'no_emission', banking: 'shallow', production: 'primary',
      vulnerability: 'low', policy: 'fiscal',
      trajectoryType: 'adjustment',
    },
    controls: {
      label: 'Controles de capital',
      shock: 'rate_up', regime: 'managed', portfolio: 'closed',
      reserves: 'limited_steril', banking: 'dependent', production: 'import_dep',
      vulnerability: 'low', policy: 'cap_controls',
      trajectoryType: 'damped',
    },
  };

  // ---------- NARRATIVES ----------
  const NARRATIVES = {
    shock: {
      rate_up: 'una subida de la tasa de interés internacional (Δi*>0)',
      rate_down: 'una caída de la tasa internacional (boom de capitales, Δi*<0)',
      deval_expect: 'un aumento de la expectativa de devaluación (Δεᵃ>0)',
      export_fall: 'una caída del precio de exportación',
      sudden_stop: 'una reversión súbita de capitales (sudden stop)',
      country_risk: 'un aumento del riesgo país',
    },
    regime: {
      fixed: 'tipo de cambio fijo', float: 'flotación limpia',
      managed: 'flotación administrada', dollarized: 'dolarización',
      capital_controls: 'control cambiario',
    },
    portfolio: {
      patient: 'capital paciente (baja movilidad)',
      speculative: 'capital especulativo (alta movilidad)',
      flight: 'fuga por expectativa de devaluación',
      closed: 'cuenta financiera parcialmente cerrada',
      perfect: 'arbitraje financiero casi perfecto',
    },
    reserves: {
      one_to_one: 'transmisión 1:1 entre reservas y oferta monetaria',
      compensating: 'banco central compensador',
      active_steril: 'esterilización activa',
      limited_steril: 'esterilización limitada',
      no_emission: 'economía sin emisión propia',
    },
  };

  // ---------- COMPILE PARAMETERS ----------
  function compileParams(selections) {
    const p = { ...BASE };
    let accum = { di_star: 0, deps_a: 0, dYX: 0, dGN: 0, dR: 0, dnn_int: 0 };
    let gamma_mults = [];
    let vuln_mult = 1.0;

    for (const [block, choice] of Object.entries(selections)) {
      const mods = BLOCK_MODS[block]?.[choice] || {};
      for (const [k, v] of Object.entries(mods)) {
        if (k === 'gamma_mult') gamma_mults.push(v);
        else if (k === 'vuln_mult') vuln_mult = v;
        else if (k.startsWith('d') && k !== 'delta') accum[k] = (accum[k] || 0) + v;
        else if (k === 'regime_flag') p.regime_flag = v;
        else p[k] = v;
      }
    }

    // Apply accumulated deltas
    p.i_star += accum.di_star;
    p.eps_a += accum.deps_a;
    p.YX0 += accum.dYX;
    p.GN += accum.dGN;
    p.R0 += accum.dR;
    p.nn_intercept += accum.dnn_int;

    // Apply gamma multipliers (compound)
    if (gamma_mults.length > 0) {
      const gm = gamma_mults.reduce((a, b) => a * b, 1);
      p.gamma = BASE.gamma * Math.min(gm, 10);
    }

    p.vuln_mult = vuln_mult;
    return p;
  }

  // ---------- COMPUTE EQUILIBRIA ----------
  function computeEquilibria(p) {
    // E0: initial equilibrium (base values)
    const E0 = { z: BASE.z0, iL: BASE.iL0, R: BASE.R0, Ms: BASE.Ms0, YX: BASE.YX0, YN: BASE.YN0 };

    // Compute curve shifts for E1
    // MM shift: Ms contraction shifts MM right (higher iL for same z)
    const dMs = -p.gamma * (p.i_star - BASE.i_star + p.eps_a) * (1 - p.sterilization) * 0.8;
    const mm_shift_iL = -dMs * 0.5 * p.vuln_mult;

    // NN shift: fiscal and structural changes
    const nn_shift_z = (p.nn_intercept - BASE.nn_intercept);

    // BB shift: external changes
    const bb_shift_z = p.gamma * (p.i_star - BASE.i_star + p.eps_a) * 0.15;

    // New equilibrium from intersection of shifted curves
    // MM': iL = (mm_intercept + mm_shift_iL) + mm_slope * z
    // NN': z = (nn_intercept + nn_shift_z) + nn_slope * iL  =>  iL = (z - nn_intercept - nn_shift_z) / nn_slope
    // Solve MM = NN for z and iL
    const a = p.mm_intercept + mm_shift_iL;
    const b = p.mm_slope;
    const c = p.nn_intercept + nn_shift_z;
    const d = p.nn_slope;
    // a + b*z = (z - c) / d  =>  d*(a + b*z) = z - c  =>  d*a + d*b*z = z - c
    // z*(1 - d*b) = d*a + c  =>  z = (d*a + c) / (1 - d*b)
    const z1 = (d * a + c) / (1 - d * b);
    const iL1 = a + b * z1;

    // R*, Ms, YX, YN at new equilibrium
    const R1 = E0.R + dMs;
    const Ms1 = E0.Ms + dMs;
    const dz = z1 - E0.z;
    const diL = iL1 - E0.iL;
    const YX1 = E0.YX + dz * 0.3 - diL * 0.15 + (p.YX0 - BASE.YX0);
    const YN1 = E0.YN - dz * 0.25 - diL * 0.1;

    const E1 = {
      z: z1, iL: Math.max(0.01, iL1),
      R: Math.max(0.05, R1), Ms: Math.max(0.1, Ms1),
      YX: Math.max(0.1, YX1), YN: Math.max(0.1, YN1),
    };

    return { E0, E1, mm_shift_iL, nn_shift_z, bb_shift_z, dMs };
  }

  // ---------- GENERATE TRAJECTORY ----------
  function generateTrajectory(p, E0, E1, steps = 500) {
    const traj = [];
    const dt = 1.0 / steps;

    // State vector
    let z = E0.z, iL = E0.iL, R = E0.R, Ms = E0.Ms, YX = E0.YX, YN = E0.YN;

    // Damping and oscillation parameters depend on vulnerability
    const damping = 2.5 / p.vuln_mult;
    const freq = 2.8 * Math.sqrt(p.adj_money * p.adj_goods) / (1 + p.sterilization);

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Use analytical damped oscillation with exponential convergence
      const env = Math.exp(-damping * t * 4);
      const osc = Math.cos(freq * t * Math.PI * 2);
      const osc2 = Math.sin(freq * t * Math.PI * 2);

      // Phase offsets for each variable (causal chain lag)
      const lag_R = 0.05, lag_Ms = 0.10, lag_iL = 0.18, lag_z = 0.25;
      const lag_YX = 0.32, lag_YN = 0.38;

      const envR = Math.exp(-damping * Math.max(0, t - lag_R) * 4);
      const envMs = Math.exp(-damping * Math.max(0, t - lag_Ms) * 4);
      const envIL = Math.exp(-damping * Math.max(0, t - lag_iL) * 4);
      const envZ = Math.exp(-damping * Math.max(0, t - lag_z) * 4);

      const oscR = Math.cos(freq * Math.max(0, t - lag_R) * Math.PI * 2);
      const oscMs = Math.cos(freq * Math.max(0, t - lag_Ms) * Math.PI * 2);
      const oscIL = Math.cos(freq * Math.max(0, t - lag_iL) * Math.PI * 2);
      const oscZ = Math.cos(freq * Math.max(0, t - lag_z) * Math.PI * 2);

      const dz = E1.z - E0.z, diL = E1.iL - E0.iL;
      const dR = E1.R - E0.R, dMs = E1.Ms - E0.Ms;
      const dYX = E1.YX - E0.YX, dYN = E1.YN - E0.YN;

      // Smooth activation (sigmoid-like start)
      const activate = (lag) => 1 / (1 + Math.exp(-25 * (t - lag)));

      z  = E1.z  - dz  * envZ  * oscZ  * activate(lag_z) - dz * (1 - activate(lag_z));
      iL = E1.iL - diL * envIL * oscIL * activate(lag_iL) - diL * (1 - activate(lag_iL));
      R  = E1.R  - dR  * envR  * oscR  * activate(lag_R) - dR * (1 - activate(lag_R));
      Ms = E1.Ms - dMs * envMs * oscMs * activate(lag_Ms) - dMs * (1 - activate(lag_Ms));

      const envYX = Math.exp(-damping * Math.max(0, t - lag_YX) * 4);
      const oscYX = Math.cos(freq * Math.max(0, t - lag_YX) * Math.PI * 2);
      const envYN = Math.exp(-damping * Math.max(0, t - lag_YN) * 4);
      const oscYN = Math.cos(freq * Math.max(0, t - lag_YN) * Math.PI * 2);

      YX = E1.YX - dYX * envYX * oscYX * activate(lag_YX) - dYX * (1 - activate(lag_YX));
      YN = E1.YN - dYN * envYN * oscYN * activate(lag_YN) - dYN * (1 - activate(lag_YN));

      traj.push({ t, z, iL, R, Ms, YX, YN });
    }
    return traj;
  }

  // ---------- BUILD NARRATIVE ----------
  function buildNarrative(sel) {
    const sh = NARRATIVES.shock[sel.shock] || 'un shock externo';
    const rg = NARRATIVES.regime[sel.regime] || 'tipo de cambio fijo';
    const pf = NARRATIVES.portfolio[sel.portfolio] || 'capital especulativo';
    const rv = NARRATIVES.reserves[sel.reserves] || 'transmisión 1:1';

    let text = `Con <strong>${rg}</strong>, <strong>${pf}</strong> y <strong>${rv}</strong>, `;
    text += `${sh} `;

    // Build causal chain based on shock type
    if (['rate_up', 'country_risk', 'deval_expect'].includes(sel.shock)) {
      text += `genera salida de capitales (ΔB*↑), caída de reservas (R*↓), `;
      if (sel.reserves === 'active_steril' || sel.reserves === 'no_emission') {
        text += `pero la esterilización <em>amortigua</em> la contracción monetaria. `;
      } else {
        text += `contracción monetaria (M<sup>s</sup>↓), `;
      }
      text += `menor crédito (L<sup>s</sup>↓), aumento de la tasa activa (i<sub>L</sub>↑) y caída de producción (Y↓). `;
      if (sel.regime === 'float') {
        text += `Con flotación, el tipo de cambio absorbe el shock (depreciación), amortiguando el ajuste real.`;
      } else if (sel.regime === 'dollarized') {
        text += `Sin emisión propia, el ajuste recae exclusivamente sobre la actividad económica y la tasa de interés.`;
      }
    } else if (sel.shock === 'rate_down') {
      text += `genera entrada de capitales (ΔB*↓), aumento de reservas (R*↑), expansión monetaria (M<sup>s</sup>↑), `;
      text += `mayor crédito, caída de la tasa activa (i<sub>L</sub>↓) y expansión de producción. `;
      text += `Posible sesgo hacia no transables y apreciación real.`;
    } else if (sel.shock === 'sudden_stop') {
      text += `genera una salida masiva de capitales, colapso de reservas, fuerte contracción monetaria, `;
      text += `disparo de la tasa activa y espiral contractiva. `;
      if (sel.vulnerability === 'currency') {
        text += `El descalce de moneda amplifica el efecto.`;
      }
    } else if (sel.shock === 'export_fall') {
      text += `reduce la oferta de exportables (Y<sub>X</sub>↓), deteriora la cuenta corriente, `;
      text += `presiona las reservas y genera ajuste contractivo.`;
    }
    return text;
  }

  // ---------- CAUSAL CHAIN NODES ----------
  function getCausalChain(sel) {
    const base = ['i*', 'ΔB*', 'R*', 'Mˢ', 'Lˢ', 'iL', 'z', 'Yx,Yn'];
    if (sel.shock === 'rate_down') return ['i*↓', 'ΔB*↓', 'R*↑', 'Mˢ↑', 'Lˢ↑', 'iL↓', 'z↓', 'Y↑'];
    if (sel.shock === 'sudden_stop') return ['i*↑↑', 'ΔB*↑↑', 'R*↓↓', 'Mˢ↓↓', 'Lˢ↓↓', 'iL↑↑', 'z↓', 'Y↓↓'];
    if (sel.shock === 'export_fall') return ['Px↓', 'Yx↓', 'C/C↓', 'R*↓', 'Mˢ↓', 'iL↑', 'z', 'Yn↓'];
    return ['i*↑', 'ΔB*↑', 'R*↓', 'Mˢ↓', 'Lˢ↓', 'iL↑', 'z↓', 'Yx↑Yn↓'];
  }

  // ---------- MM-NN-BB CURVE DATA ----------
  function getCurves(p, eq) {
    const zRange = [0.3, 1.8];
    const pts = 80;

    const makeLine = (fn) => {
      const arr = [];
      for (let i = 0; i <= pts; i++) {
        const z = zRange[0] + (zRange[1] - zRange[0]) * i / pts;
        arr.push({ z, iL: fn(z) });
      }
      return arr;
    };

    // Original curves
    const MM0 = makeLine(z => BASE.mm_intercept + BASE.mm_slope * z);
    const NN0 = makeLine(z => (z - BASE.nn_intercept) / BASE.nn_slope);
    const BB0 = makeLine(z => (z - BASE.bb_intercept) / BASE.bb_slope / 8);

    // Shifted curves
    const MM1 = makeLine(z => (p.mm_intercept + eq.mm_shift_iL) + p.mm_slope * z);
    const NN1 = makeLine(z => (z - p.nn_intercept - eq.nn_shift_z) / p.nn_slope);
    const BB1 = makeLine(z => ((z - BASE.bb_intercept - eq.bb_shift_z) / BASE.bb_slope / 8));

    return { MM0, NN0, BB0, MM1, NN1, BB1, zRange };
  }

  // ---------- PUBLIC API ----------
  return {
    BASE, SCENARIOS, compileParams, computeEquilibria,
    generateTrajectory, buildNarrative, getCausalChain, getCurves,
  };
})();
