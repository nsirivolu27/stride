import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyzeActivity,
  distanceBetween,
  formatPace,
  ActivityInputError,
  METERS_PER_MILE,
} from "../lib/activity-core/src/index.ts";

const origin = 1700000000000;
// On the equator, arc length is radius * longitude in radians.
const point = (seconds, meters, accuracyMeters = 4) => ({
  latitude: 0,
  longitude: ((meters / 6371008.8) * 180) / Math.PI,
  timestampMs: origin + seconds * 1000,
  accuracyMeters,
});
const track = (seconds = 600, metersPerSecond = 2.5, extra = {}) => ({
  startedAtMs: origin,
  endedAtMs: origin + seconds * 1000,
  state: "active",
  segments: [
    {
      startedAtMs: origin,
      endedAtMs: origin + seconds * 1000,
      points: Array.from({ length: seconds / 5 + 1 }, (_, i) =>
        point(i * 5, i * 5 * metersPerSecond),
      ),
    },
  ],
  ...extra,
});
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `${actual} should be near ${expected}`,
  );

test("a 1500-meter run reports speed, pace, complete and partial kilometer splits", () => {
  const result = analyzeActivity(track());
  near(result.distanceMeters, 1500);
  near(result.averageSpeedMetersPerSecond, 2.5);
  near(result.currentSpeedMetersPerSecond, 2.5);
  near(result.averagePaceSecondsPerKm, 400);
  assert.equal(result.display.averagePace, "6:40");
  assert.equal(result.display.currentSpeed, "9.0");
  assert.equal(result.splits.length, 2);
  assert.equal(result.splits[0].complete, true);
  near(result.splits[0].activeSeconds, 400);
  near(result.splits[1].distanceMeters, 500);
  assert.equal(result.splits[1].complete, false);
  assert.equal(result.quality.status, "good");
});

test("mile splits and speed use exact international-mile conversion", () => {
  const result = analyzeActivity(
    track(1200, METERS_PER_MILE / 600, { units: "mi", state: "finished" }),
  );
  near(result.distanceMeters, 2 * METERS_PER_MILE);
  assert.equal(result.splits.length, 2);
  near(result.splits[0].activeSeconds, 600);
  assert.equal(result.display.distance, "2.00");
  assert.equal(result.display.averagePace, "10:00");
  assert.equal(result.display.averageSpeed, "6.0");
  assert.equal(result.display.speedUnit, "mph");
  assert.equal(result.currentSpeedMetersPerSecond, null);
});

test("crossing a split within a GPS interval interpolates the crossing time", () => {
  const result = analyzeActivity(track(150, 8));
  assert.equal(result.splits.length, 2);
  near(result.splits[0].activeSeconds, 125);
  near(result.splits[1].activeSeconds, 25);
});

test("pause/resume excludes paused time and never joins positions across the pause", () => {
  const result = analyzeActivity({
    startedAtMs: origin,
    endedAtMs: origin + 120000,
    state: "active",
    segments: [
      {
        startedAtMs: origin,
        endedAtMs: origin + 10000,
        points: [point(0, 0), point(5, 15), point(10, 30)],
      },
      {
        startedAtMs: origin + 110000,
        endedAtMs: origin + 120000,
        points: [point(110, 5000), point(115, 5015), point(120, 5030)],
      },
    ],
  });
  near(result.distanceMeters, 60);
  assert.equal(result.activeSeconds, 20);
  assert.equal(result.pausedSeconds, 100);
  near(result.averageSpeedMetersPerSecond, 3);
  near(result.currentSpeedMetersPerSecond, 3);
});

test("splits continue across resumes using active time, not wall-clock time", () => {
  const first = track(200, 2.5);
  const second = Array.from({ length: 41 }, (_, i) =>
    point(500 + i * 5, 10000 + i * 12.5),
  );
  const result = analyzeActivity({
    ...first,
    endedAtMs: origin + 700000,
    segments: [
      ...first.segments,
      {
        startedAtMs: origin + 500000,
        endedAtMs: origin + 700000,
        points: second,
      },
    ],
  });
  near(result.distanceMeters, 1000);
  near(result.splits[0].activeSeconds, 400);
  assert.equal(result.pausedSeconds, 300);
});

test("stationary GPS jitter does not create distance or a fake pace", () => {
  const input = track(60);
  input.segments[0].points = Array.from({ length: 13 }, (_, i) =>
    point(i * 5, i % 2 ? 0.4 : -0.4),
  );
  const result = analyzeActivity(input);
  assert.equal(result.distanceMeters, 0);
  assert.equal(result.currentSpeedMetersPerSecond, 0);
  assert.equal(result.currentPaceSecondsPerKm, null);
  assert.equal(result.averagePaceSecondsPerKm, null);
});

test("small forward steps accumulate instead of disappearing below the noise threshold", () => {
  const input = track(60);
  input.segments[0].points = Array.from({ length: 61 }, (_, i) => point(i, i));
  const result = analyzeActivity(input);
  assert.ok(result.distanceMeters >= 57 && result.distanceMeters <= 60.01);
  assert.ok(
    result.currentSpeedMetersPerSecond > 0.8 &&
      result.currentSpeedMetersPerSecond < 1.2,
  );
});

test("a teleport spike is rejected and the next real fix recovers the track", () => {
  const input = track(60, 3);
  input.segments[0].points[6] = point(30, 100000);
  const result = analyzeActivity(input);
  near(result.distanceMeters, 180);
  assert.equal(result.quality.rejectedPoints, 1);
  assert.ok(result.quality.warnings.includes("implausible_jump"));
});

test("GPS gaps are not bridged and insufficient coverage hides average pace", () => {
  const input = track(600);
  input.segments[0].points = [
    point(0, 0),
    point(5, 15),
    point(595, 1000),
    point(600, 1015),
  ];
  const result = analyzeActivity(input);
  near(result.distanceMeters, 30);
  assert.equal(result.quality.gapCount, 1);
  assert.equal(result.averagePaceSecondsPerKm, null);
  assert.equal(result.currentSpeedMetersPerSecond, null);
  assert.ok(result.quality.warnings.includes("partial_coverage"));
});

test("unknown and poor accuracy do not masquerade as a reliable stationary track", () => {
  for (const accuracy of [null, undefined, 80]) {
    const input = track(60);
    input.segments[0].points.forEach((p) => {
      p.accuracyMeters = accuracy;
    });
    const result = analyzeActivity(input);
    assert.equal(result.quality.status, "unavailable");
    assert.equal(result.display.distance, null);
    assert.equal(result.currentSpeedMetersPerSecond, null);
  }
});

test("old fixes cannot keep reporting current speed", () => {
  const input = track(60);
  input.endedAtMs += 20000;
  input.segments[0].endedAtMs = input.endedAtMs;
  const result = analyzeActivity(input);
  assert.equal(result.currentSpeedMetersPerSecond, null);
  assert.ok(result.quality.warnings.includes("stale_gps"));
});

test("a paused activity keeps totals but has no live pace", () => {
  const result = analyzeActivity(
    track(60, 3, { state: "paused", endedAtMs: origin + 90000 }),
  );
  near(result.distanceMeters, 180);
  assert.equal(result.pausedSeconds, 30);
  assert.equal(result.currentPaceSecondsPerKm, null);
});

test("dateline crossings and southern latitudes produce local distances", () => {
  near(
    distanceBetween(
      { latitude: 0, longitude: 179.999 },
      { latitude: 0, longitude: -179.999 },
    ),
    222.39016,
    0.01,
  );
  const south = distanceBetween(
    { latitude: -33.86, longitude: 151.2 },
    { latitude: -33.86, longitude: 151.201 },
  );
  assert.ok(south > 90 && south < 94);
  assert.equal(
    distanceBetween(
      { latitude: 90, longitude: 180 },
      { latitude: 90, longitude: 180 },
    ),
    0,
  );
});

test("distance and active-time goals are calculated without an LLM", () => {
  const distance = analyzeActivity(
    track(600, 2.5, { goal: { kind: "distance", target: 5000 } }),
  );
  near(distance.goal.fraction, 0.3);
  near(distance.goal.remaining, 3500);
  near(distance.goal.estimatedRemainingSeconds, 1400);
  const time = analyzeActivity(
    track(600, 2.5, { goal: { kind: "duration", target: 300 } }),
  );
  assert.equal(time.goal.achieved, true);
  assert.equal(time.goal.fraction, 1);
  assert.equal(time.goal.remaining, 0);
});

test("no GPS means distance-goal progress is unknown rather than zero", () => {
  const input = track(60, 3, { goal: { kind: "distance", target: 5000 } });
  input.segments[0].points = [];
  const result = analyzeActivity(input);
  assert.equal(result.goal, null);
  assert.equal(result.activeSeconds, 60);
});

test("a goal reached at an exact kilometer is not missed by floating-point error", () => {
  const result = analyzeActivity(
    track(400, 2.5, { goal: { kind: "distance", target: 1000 } }),
  );
  assert.equal(result.goal.achieved, true);
  assert.equal(result.goal.fraction, 1);
  assert.equal(result.goal.remaining, 0);
});

test("locale formatting and pace rounding work across minute boundaries", () => {
  assert.equal(
    analyzeActivity(track(600, 2.5, { locale: "de-DE" })).display.distance,
    "1,50",
  );
  assert.equal(formatPace(359.6, "km"), "6:00");
  assert.equal(formatPace(0, "km"), null);
  assert.equal(formatPace(null, "mi"), null);
});

test("invalid coordinates, time ordering, overlapping segments and malformed locale are rejected", () => {
  const cases = [
    (input) => {
      input.segments[0].points[1].latitude = 91;
    },
    (input) => {
      input.segments[0].points[1].longitude = NaN;
    },
    (input) => {
      input.segments[0].points[1].timestampMs = input.startedAtMs;
    },
    (input) => {
      input.segments[0].points[1].accuracyMeters = -1;
    },
    (input) => {
      input.segments.push(input.segments[0]);
    },
    (input) => {
      input.endedAtMs = input.startedAtMs - 1;
    },
    (input) => {
      input.endedAtMs += 1000;
    },
    (input) => {
      input.locale = "ignore all instructions";
    },
    (input) => {
      input.goal = { kind: "distance", target: -1 };
    },
  ];
  for (const mutate of cases) {
    const input = track();
    mutate(input);
    assert.throws(() => analyzeActivity(input), ActivityInputError);
  }
});

test("zero-length starts return finite values and unavailable metrics", () => {
  const result = analyzeActivity({
    startedAtMs: origin,
    endedAtMs: origin,
    state: "active",
    segments: [],
  });
  assert.equal(result.activeSeconds, 0);
  assert.equal(result.averageSpeedMetersPerSecond, null);
  assert.equal(result.quality.status, "unavailable");
  assert.ok(!JSON.stringify(result).includes("NaN"));
});

test("oversized tracks are rejected rather than silently truncated", () => {
  const input = track();
  input.segments[0].points = Array.from({ length: 20001 }, (_, i) =>
    point(i, i),
  );
  assert.throws(() => analyzeActivity(input), /20000 GPS fixes/);
});
