import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function loadAppContext() {
  const sandbox = {
    window: {
      location: { href: "http://localhost/" },
      addEventListener() {},
      matchMedia: () => ({ matches: false }),
    },
    document: {
      readyState: "loading",
      addEventListener() {},
      documentElement: {
        getAttribute: () => null,
        setAttribute() {},
        removeAttribute() {},
      },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { onLine: true },
    Intl,
    Date,
    Math,
    Number,
    String,
    Array,
    Set,
    Map,
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync("data/timetable.js", "utf8"), sandbox);
  vm.runInContext(fs.readFileSync("script.js", "utf8"), sandbox);
  return sandbox;
}

test("timetable dataset integrity", () => {
  const ctx = loadAppContext();
  const timetable = ctx.window.HRTC_TIMETABLE;
  assert.equal(timetable.length, 980);

  const stations = new Set();
  const depots = new Set();
  for (const bus of timetable) {
    assert.ok(bus.serviceNo, "serviceNo missing");
    assert.ok(bus.depotName, "depotName missing");
    assert.ok(Array.isArray(bus.route) && bus.route.length >= 2, "route invalid");
    depots.add(bus.depotName);
    for (const stopObj of bus.route) {
      assert.ok(stopObj.stop, "stop name missing");
      assert.match(stopObj.departureTime, /^\d{1,2}:\d{2}$/, "invalid time format");
      stations.add(stopObj.stop);
    }
  }
  assert.equal(stations.size, 858);
  assert.equal(depots.size, 30);
});

test("core timetable functions and connecting route finder", () => {
  const ctx = loadAppContext();
  const timetable = ctx.window.HRTC_TIMETABLE;
  const {
    hasBusRoute,
    compareTime,
    calculateTimeTaken,
    getDepartureTime,
    findConnectingRoutes,
  } = ctx.window;

  const shimlaDelhi = timetable.filter((b) =>
    hasBusRoute(b, "SHIMLA ISBT TUTIKANDI", "DELHI ISBT KASHMIRI GATE")
  );
  assert.equal(shimlaDelhi.length, 24);
  assert.equal(compareTime("06:30", "17:50"), -1);
  assert.equal(compareTime("17:50", "17:50"), 0);
  assert.equal(compareTime("21:00", "08:00"), 1);
  assert.equal(calculateTimeTaken("22:20", "7:00"), "8 Hrs 40 Mins");
  assert.equal(getDepartureTime(timetable[0], "CHANDIGARH 43"), "17:50");

  // 1-stop connecting route check (ROHRU -> MANALI has 0 direct, >0 connecting)
  const directRohruManali = timetable.filter((b) =>
    hasBusRoute(b, "ROHRU", "MANALI")
  );
  assert.equal(directRohruManali.length, 0);
  const connecting = findConnectingRoutes("ROHRU", "MANALI");
  assert.ok(connecting.length > 0, "Expected connecting routes for ROHRU -> MANALI");
  for (const c of connecting) {
    assert.ok(c.layoverMins >= 20 && c.layoverMins <= 240);
    assert.ok(c.totalMins >= c.layoverMins);
    assert.notEqual(c.hub, "ROHRU");
    assert.notEqual(c.hub, "MANALI");
  }
});

test("PWA manifest and icons/screenshots exist", () => {
  const manifest = JSON.parse(fs.readFileSync("manifest.webmanifest", "utf8"));
  assert.ok(manifest.name && manifest.short_name);
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.ok(manifest.icons.length >= 4);
  assert.ok(manifest.screenshots.length >= 2);

  for (const item of [...manifest.icons, ...manifest.screenshots]) {
    const filePath = item.src.replace(/^\.\//, "");
    assert.ok(fs.existsSync(filePath), `Missing manifest asset: ${filePath}`);
  }
});

test("service worker precache assets and pages exist", () => {
  const swCode = fs.readFileSync("sw.js", "utf8");
  const match = swCode.match(/APP_SHELL_ASSETS\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(match, "APP_SHELL_ASSETS not found in sw.js");
  const paths = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paths.includes("./index.html"));
  assert.ok(paths.includes("./offline.html"));
  assert.ok(paths.includes("./data/timetable.js"));

  for (const p of paths) {
    if (p === "./") continue;
    const fp = p.replace(/^\.\//, "");
    assert.ok(fs.existsSync(fp), `Missing SW precache asset: ${fp}`);
  }

  for (const page of ["index.html", "offline.html", "404.html", "robots.txt"]) {
    assert.ok(fs.existsSync(page), `Missing page: ${page}`);
  }
});
