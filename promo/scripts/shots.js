// Runs inside the game page (?promo). Defines every shot of the trailer: where the ship starts, how it is
// steered (autopilot) and how the camera moves. capture.mjs calls setup(), then frame(i) + advance(1/30) per frame.
(() => {
  const P = window.__promo;
  const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
  const fwd = (h) => ({ x: -Math.sin(h), z: -Math.cos(h) });
  const rgt = (h) => ({ x: Math.cos(h), z: -Math.sin(h) });
  const headTo = (b, x, z) => Math.atan2(-(x - b.x), -(z - b.z));
  const steerTo = (b, x, z, throttle = 1, boost = false, gain = 2.2) => ({
    throttle, boost, steer: Math.max(-1, Math.min(1, wrap(headTo(b, x, z) - b.heading) * gain)),
  });
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  /** Camera behind the ship along a smoothed heading; side > 0 slides it to the ship's right. */
  const chase = ({ back, up, ahead = 6, aimUp = 1.5, side = 0, aimSide = 0, k = 0.08 }) => {
    let h = null;
    return (cam, b) => {
      h = h === null ? b.heading : h + wrap(b.heading - h) * k;
      const f = fwd(h), r = rgt(h);
      cam.position.set(b.x - f.x * back + r.x * side, up, b.z - f.z * back + r.z * side);
      cam.lookAt(b.x + f.x * ahead + r.x * aimSide, aimUp, b.z + f.z * ahead + r.z * aimSide);
    };
  };
  const reset = (races = false) => { P.setLabels(false); P.setToasts(!races); P.setRaces(races); P.closePanel(); P.resetRace(); P.setCamera(null); P.setControls(null); P.setView('sail'); };

  const panelShot = (pick) => {
    let m, done = false;
    return {
      warm: 4, frames: 60,
      setup() {
        reset();
        m = P.markers.find(pick);
        const zc = P.ZONES.find((z) => z.id === m.zone);
        let dx = m.x - zc.x, dz = m.z - zc.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const sx = m.x + dx * 15, sz = m.z + dz * 15;
        P.teleport(sx, sz, Math.atan2(dx, dz));
        done = false;
        P.setControls((b) => (Math.hypot(m.x - b.x, m.z - b.z) < 7 ? { throttle: 0, steer: 0, boost: false } : steerTo(b, m.x, m.z, 0.55)));
        P.setCamera(chase({ back: 21, up: 9, ahead: 3, aimUp: -2, side: 7, aimSide: 2 }));
      },
      frame(i) { if (i === 22 && !done) { done = true; P.openMarker(m.key); } },
    };
  };

  const shots = {
    hook: {
      warm: 50, frames: 90,
      setup() {
        reset();
        P.teleport(28, 45, 0);
        P.setControls((b, t) => ({ throttle: 1, boost: true, steer: Math.sin(t * 0.9) * 0.22 }));
        P.setCamera(chase({ back: 13, up: 3.2, ahead: 14, aimUp: 3.5, side: 3 }));
      },
      frame(i) { if (i === 6 || i === 48) P.hop(); },
    },
    cruise: {
      warm: 40, frames: 110,
      setup() {
        reset();
        P.teleport(-40, 14, headTo({ x: -40, z: 14 }, -22, -95));
        P.setControls((b) => steerTo(b, -22, -95, 1, true));
        P.setCamera(chase({ back: 42, up: 30, ahead: 16, aimUp: 0, side: 14, k: 0.05 }));
      },
      frame() {},
    },
    'panel-projects': panelShot((m) => m.section === 'projects' && m.featured),
    'panel-career': panelShot((m) => m.section === 'experience'),
    'panel-skills': panelShot((m) => m.key === 'skills'),
    'panel-contact': panelShot((m) => m.key === 'contact'),
    dolphins: {
      warm: 45, frames: 80,
      setup() {
        reset();
        P.teleport(-40, 14, headTo({ x: -40, z: 14 }, -22, -95));
        P.setControls((b) => steerTo(b, -22, -95, 0.9));
        let h = null;
        P.setCamera((cam, b) => {
          h = h === null ? b.heading : h + wrap(b.heading - h) * 0.06;
          const f = fwd(h), r = rgt(h);
          cam.position.set(b.x + r.x * 24 + f.x * 10, 7, b.z + r.z * 24 + f.z * 10);
          cam.lookAt(b.x + f.x * 5, 2, b.z + f.z * 5);
        });
      },
      frame() {},
    },
    kraken: {
      warm: 0, frames: 135,
      setup() {
        reset();
        const K = P.KRAKEN;
        P.teleport(K.x - 34, K.z + 34, headTo({ x: K.x - 34, z: K.z + 34 }, K.x, K.z));
        let flee = false;
        P.setControls((b) => {
          if (Math.hypot(K.x - b.x, K.z - b.z) < 19) flee = true;
          return flee ? steerTo(b, K.x - 80, K.z + 40, 1, true) : steerTo(b, K.x, K.z, 0.8);
        });
        P.setCamera((cam, b) => {
          const mx = (b.x + K.x) / 2, mz = (b.z + K.z) / 2;
          cam.position.set(mx - 42, 26, mz + 42);
          cam.lookAt(mx, 2, mz);
        });
      },
      frame() {},
    },
    overboard: {
      warm: 0, frames: 120,
      setup() {
        reset();
        P.teleport(-20, 122, Math.PI);
        P.setControls(() => ({ throttle: 1, steer: 0, boost: true }));
        P.setCamera(chase({ back: 22, up: 10, ahead: 8, aimUp: 2, side: -5 }));
      },
      frame() {},
    },
    race: {
      warm: 0, frames: 1500, untilFinished: 150,
      setup() {
        reset(true);
        const g = P.RACES.lap.gates, g0 = g[0], f = fwd(g0.heading);
        P.teleport(g0.x - f.x * 14, g0.z - f.z * 14, g0.heading);
        P.setControls((b) => {
          if (P.race.phase === 'finished') return { throttle: 0.3, steer: 0, boost: false };
          const t = P.race.phase === 'racing' && P.race.course === 'lap' ? g[P.race.next] : g0;
          return steerTo(b, t.x, t.z, 1, true, 2.8);
        });
        P.setCamera(chase({ back: 19, up: 7, ahead: 12, aimUp: 2.5, k: 0.1 }));
      },
      frame() {},
    },
    controls: {
      warm: 30, frames: 130,
      setup() {
        reset();
        P.teleport(36, -2, headTo({ x: 36, z: -2 }, 40, -80));
        P.setControls((b, t) => ({ throttle: 1, boost: false, steer: Math.sin(t * 1.3) * 0.8 }));
      },
      frame() {},
    },
    finale: {
      warm: 20, frames: 135,
      setup() {
        reset();
        P.teleport(0, 32, 0);
        P.setControls(() => ({ throttle: 0.7, steer: 0, boost: false }));
        let n = 0;
        P.setCamera((cam, b) => {
          const t = ease(Math.min(1, n++ / 110));
          cam.position.set(lerp(b.x, 0, t), lerp(8, 48, t), lerp(b.z + 20, 62, t));
          cam.lookAt(lerp(b.x, 0, t), lerp(1.5, 0, t), lerp(b.z - 8, -30, t));
        });
      },
      frame() {},
    },
  };
  window.__shots = shots;
  window.__shotState = () => ({ phase: P.race.phase, next: P.race.next, time: P.race.time, result: P.race.result ?? null, sinking: P.sinking, x: P.boat.x, z: P.boat.z });
})();
