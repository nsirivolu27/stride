// No framework, storage, clock, network, or provider dependencies. Reuse this
// module on the phone so a lost connection never has to stop the activity clock.
export type Units = "km" | "mi";
export type ActivityState = "active" | "paused" | "finished";
export interface TrackPoint {
  latitude: number;
  longitude: number;
  timestampMs: number;
  accuracyMeters?: number | null;
}
export interface ActiveSegment {
  startedAtMs: number;
  endedAtMs: number;
  points: TrackPoint[];
}
export interface ActivityGoal {
  kind: "distance" | "duration";
  // Meters for distance, active seconds for duration. Independent of display units.
  target: number;
}
export interface ActivityInput {
  startedAtMs: number;
  endedAtMs: number;
  state: ActivityState;
  segments: ActiveSegment[];
  units?: Units;
  locale?: string;
  goal?: ActivityGoal;
}
export type QualityWarning =
  | "no_gps"
  | "poor_accuracy"
  | "implausible_jump"
  | "gps_gap"
  | "partial_coverage"
  | "stale_gps";
export interface ActivitySplit {
  index: number;
  complete: boolean;
  distanceMeters: number;
  activeSeconds: number;
  paceSecondsPerKm: number | null;
}
export interface GoalProgress {
  kind: "distance" | "duration";
  target: number;
  completed: number;
  remaining: number;
  fraction: number;
  achieved: boolean;
  estimatedRemainingSeconds: number | null;
}
export class ActivityInputError extends Error {}

export const METERS_PER_MILE = 1609.344;
const MAX_GAP_MS = 30000;
const STALE_MS = 15000;
const SPEED_WINDOW_SECONDS = 20;
const MAX_SPEED_MPS = 15;
const MAX_ACCURACY_METERS = 35;

function requireValid(condition: boolean, message: string): asserts condition {
  if (!condition) throw new ActivityInputError(message);
}

export function canonicalLocale(locale = "en"): string {
  requireValid(
    locale.length <= 35 && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(locale),
    "Use a valid language tag, such as en-GB or es-MX.",
  );
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    throw new ActivityInputError(
      "Use a valid language tag, such as en-GB or es-MX.",
    );
  }
}

function validate(input: ActivityInput): void {
  const validTime = (n: number) =>
    Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000;
  requireValid(
    validTime(input.startedAtMs) && validTime(input.endedAtMs),
    "Activity timestamps must be valid Unix milliseconds.",
  );
  requireValid(
    input.endedAtMs >= input.startedAtMs &&
      input.endedAtMs - input.startedAtMs <= 7 * 86400000,
    "Activity duration must be between zero and seven days.",
  );
  requireValid(
    ["active", "paused", "finished"].includes(input.state),
    "Invalid activity state.",
  );
  requireValid(
    input.units === undefined || input.units === "km" || input.units === "mi",
    "Use km or mi.",
  );
  canonicalLocale(input.locale);
  requireValid(
    input.segments.length <= 256 &&
      input.segments.reduce(
        (count, segment) => count + segment.points.length,
        0,
      ) <= 20000,
    "An activity can contain at most 256 active segments and 20000 GPS fixes.",
  );
  let previousEnd = input.startedAtMs;
  for (const segment of input.segments) {
    requireValid(
      validTime(segment.startedAtMs) &&
        validTime(segment.endedAtMs) &&
        segment.startedAtMs >= previousEnd &&
        segment.endedAtMs >= segment.startedAtMs &&
        segment.endedAtMs <= input.endedAtMs,
      "Active segments must be ordered, non-overlapping, and within the activity.",
    );
    let previousTime = -1;
    for (const point of segment.points) {
      requireValid(
        validTime(point.timestampMs) &&
          point.timestampMs >= segment.startedAtMs &&
          point.timestampMs <= segment.endedAtMs &&
          point.timestampMs > previousTime,
        "GPS timestamps must increase within each active segment.",
      );
      requireValid(
        Number.isFinite(point.latitude) &&
          Math.abs(point.latitude) <= 90 &&
          Number.isFinite(point.longitude) &&
          Math.abs(point.longitude) <= 180,
        "GPS coordinates are outside valid latitude/longitude ranges.",
      );
      requireValid(
        point.accuracyMeters == null ||
          (Number.isFinite(point.accuracyMeters) && point.accuracyMeters >= 0),
        "GPS accuracy must be non-negative or unknown.",
      );
      previousTime = point.timestampMs;
    }
    previousEnd = segment.endedAtMs;
  }
  if (input.state === "active" && input.segments.length) {
    requireValid(
      previousEnd === input.endedAtMs,
      "An active activity's last segment must end at the observation time.",
    );
  }
  if (input.goal) {
    requireValid(
      ["distance", "duration"].includes(input.goal.kind) &&
        Number.isFinite(input.goal.target) &&
        input.goal.target >= 1 &&
        input.goal.target <= 1000000,
      "Goals need a distance or duration target between 1 and 1000000.",
    );
  }
}

export function distanceBetween(
  a: Pick<TrackPoint, "latitude" | "longitude">,
  b: Pick<TrackPoint, "latitude" | "longitude">,
): number {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * radians) / 2) ** 2 +
    Math.cos(a.latitude * radians) *
      Math.cos(b.latitude * radians) *
      Math.sin(((b.longitude - a.longitude) * radians) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return `${hours ? `${hours}:` : ""}${hours ? String(minutes).padStart(2, "0") : minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function formatPace(
  secondsPerKm: number | null,
  units: Units,
): string | null {
  if (
    secondsPerKm === null ||
    !Number.isFinite(secondsPerKm) ||
    secondsPerKm <= 0
  )
    return null;
  const total = Math.round(
    secondsPerKm * (units === "mi" ? METERS_PER_MILE / 1000 : 1),
  );
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function goalProgress(
  goal: ActivityGoal | undefined,
  distance: number,
  activeSeconds: number,
  paceSecondsPerKm: number | null,
): GoalProgress | null {
  if (!goal) return null;
  const completed = goal.kind === "distance" ? distance : activeSeconds;
  // Haversine sums can land a fraction of a micrometer below an exact split.
  const achieved = completed + 1e-7 >= goal.target;
  const remaining = achieved ? 0 : Math.max(0, goal.target - completed);
  return {
    ...goal,
    completed,
    remaining,
    fraction: achieved ? 1 : Math.min(1, completed / goal.target),
    achieved,
    estimatedRemainingSeconds:
      remaining === 0
        ? 0
        : goal.kind === "duration"
          ? remaining
          : paceSecondsPerKm === null
            ? null
            : (remaining * paceSecondsPerKm) / 1000,
  };
}

export function analyzeActivity(input: ActivityInput) {
  validate(input);
  const units = input.units ?? "km";
  const locale = canonicalLocale(input.locale);
  const unitMeters = units === "mi" ? METERS_PER_MILE : 1000;
  const warnings = new Set<QualityWarning>();
  const splits: ActivitySplit[] = [];
  const movement: { start: number; end: number; meters: number }[] = [];
  const coverage: { start: number; end: number }[] = [];
  let distanceMeters = 0;
  let activeSeconds = 0;
  let coveredSeconds = 0;
  let rejectedPoints = 0;
  let gapCount = 0;
  let lastValidTimestamp: number | null = null;
  let lastSplitSeconds = 0;
  let completedSplits = 0;
  let lastSegmentStartSeconds = 0;

  for (const segment of input.segments) {
    // Each explicit resume starts a new anchor: never count travel while paused.
    let previous: TrackPoint | null = null;
    let anchor: TrackPoint | null = null;
    lastValidTimestamp = null;
    lastSegmentStartSeconds = activeSeconds;
    for (const point of segment.points) {
      if (
        point.accuracyMeters == null ||
        point.accuracyMeters > MAX_ACCURACY_METERS
      ) {
        rejectedPoints++;
        warnings.add("poor_accuracy");
        previous = anchor = null;
        continue;
      }
      if (!previous || !anchor) {
        previous = anchor = point;
        lastValidTimestamp = point.timestampMs;
        continue;
      }
      const seconds = (point.timestampMs - previous.timestampMs) / 1000;
      if (seconds * 1000 > MAX_GAP_MS) {
        gapCount++;
        warnings.add("gps_gap");
        previous = anchor = point;
        lastValidTimestamp = point.timestampMs;
        continue;
      }
      if (distanceBetween(previous, point) / seconds > MAX_SPEED_MPS) {
        rejectedPoints++;
        warnings.add("implausible_jump");
        continue;
      }
      const start =
        activeSeconds + (previous.timestampMs - segment.startedAtMs) / 1000;
      const end =
        activeSeconds + (point.timestampMs - segment.startedAtMs) / 1000;
      coverage.push({ start, end });
      coveredSeconds += seconds;
      const meters = distanceBetween(anchor, point);
      // Retain the distance anchor for small displacements so slow walking can
      // accumulate past the deadband instead of losing every small step.
      const noiseMeters = Math.max(
        2,
        Math.min(8, ((anchor.accuracyMeters ?? 0) + point.accuracyMeters) / 4),
      );
      if (meters >= noiseMeters) {
        movement.push({ start, end, meters });
        const nextDistance = distanceMeters + meters;
        while ((completedSplits + 1) * unitMeters <= nextDistance + 1e-7) {
          const crossing =
            start +
            (end - start) *
              Math.min(
                1,
                ((completedSplits + 1) * unitMeters - distanceMeters) / meters,
              );
          const duration = crossing - lastSplitSeconds;
          splits.push({
            index: completedSplits + 1,
            complete: true,
            distanceMeters: unitMeters,
            activeSeconds: duration,
            paceSecondsPerKm: (duration * 1000) / unitMeters,
          });
          completedSplits++;
          lastSplitSeconds = crossing;
        }
        distanceMeters = nextDistance;
        anchor = point;
      }
      previous = point;
      lastValidTimestamp = point.timestampMs;
    }
    activeSeconds += (segment.endedAtMs - segment.startedAtMs) / 1000;
  }

  const elapsedSeconds = (input.endedAtMs - input.startedAtMs) / 1000;
  const coverageRatio =
    activeSeconds > 0 ? Math.min(1, coveredSeconds / activeSeconds) : 0;
  const fresh =
    lastValidTimestamp !== null &&
    input.endedAtMs - lastValidTimestamp <= STALE_MS;
  if (!coveredSeconds) warnings.add("no_gps");
  else if (coverageRatio < 0.8) warnings.add("partial_coverage");
  if (input.state === "active" && !fresh) warnings.add("stale_gps");
  const qualityStatus = !coveredSeconds
    ? ("unavailable" as const)
    : warnings.size
      ? ("limited" as const)
      : ("good" as const);
  const averageSpeedMetersPerSecond =
    coverageRatio >= 0.8 && activeSeconds > 0
      ? distanceMeters / activeSeconds
      : null;
  const averagePaceSecondsPerKm =
    averageSpeedMetersPerSecond !== null && distanceMeters >= 30
      ? 1000 / averageSpeedMetersPerSecond
      : null;

  const windowStart = Math.max(
    lastSegmentStartSeconds,
    activeSeconds - SPEED_WINDOW_SECONDS,
  );
  const windowSeconds = activeSeconds - windowStart;
  const overlap = (start: number, end: number) =>
    Math.max(0, Math.min(activeSeconds, end) - Math.max(windowStart, start));
  const recentCoverage = coverage.reduce(
    (total, interval) => total + overlap(interval.start, interval.end),
    0,
  );
  const recentMeters = movement.reduce(
    (total, interval) =>
      total +
      (interval.meters * overlap(interval.start, interval.end)) /
        (interval.end - interval.start),
    0,
  );
  const currentSpeedMetersPerSecond =
    input.state === "active" &&
    fresh &&
    windowSeconds >= 5 &&
    recentCoverage / windowSeconds >= 0.8
      ? recentMeters / windowSeconds
      : null;
  const currentPaceSecondsPerKm =
    currentSpeedMetersPerSecond !== null && currentSpeedMetersPerSecond >= 0.3
      ? 1000 / currentSpeedMetersPerSecond
      : null;
  const partialMeters = distanceMeters - completedSplits * unitMeters;
  if (partialMeters > 1e-7) {
    const seconds = activeSeconds - lastSplitSeconds;
    splits.push({
      index: completedSplits + 1,
      complete: false,
      distanceMeters: partialMeters,
      activeSeconds: seconds,
      paceSecondsPerKm:
        partialMeters >= 30 && seconds > 0
          ? (seconds * 1000) / partialMeters
          : null,
    });
  }
  if (coverageRatio < 0.8) {
    for (const split of splits) split.paceSecondsPerKm = null;
  }
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const speed = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const speedFactor = units === "mi" ? 3600 / METERS_PER_MILE : 3.6;
  return {
    state: input.state,
    units,
    locale,
    distanceMeters,
    elapsedSeconds,
    activeSeconds,
    pausedSeconds: Math.max(0, elapsedSeconds - activeSeconds),
    averageSpeedMetersPerSecond,
    averagePaceSecondsPerKm,
    currentSpeedMetersPerSecond,
    currentPaceSecondsPerKm,
    quality: {
      status: qualityStatus,
      coverageRatio,
      rejectedPoints,
      gapCount,
      warnings: [...warnings],
    },
    splits,
    goal:
      input.goal?.kind === "distance" && !coveredSeconds
        ? null
        : goalProgress(
            input.goal,
            distanceMeters,
            activeSeconds,
            averagePaceSecondsPerKm,
          ),
    display: {
      distance: coveredSeconds
        ? number.format(distanceMeters / unitMeters)
        : null,
      activeTime: formatDuration(activeSeconds),
      averagePace: formatPace(averagePaceSecondsPerKm, units),
      currentPace: formatPace(currentPaceSecondsPerKm, units),
      averageSpeed:
        averageSpeedMetersPerSecond === null
          ? null
          : speed.format(averageSpeedMetersPerSecond * speedFactor),
      currentSpeed:
        currentSpeedMetersPerSecond === null
          ? null
          : speed.format(currentSpeedMetersPerSecond * speedFactor),
      distanceUnit: units,
      paceUnit: units === "mi" ? ("min/mi" as const) : ("min/km" as const),
      speedUnit: units === "mi" ? ("mph" as const) : ("km/h" as const),
    },
  };
}

export type ActivityMetrics = ReturnType<typeof analyzeActivity>;

export function describeActivity(metrics: ActivityMetrics): string {
  const { display, goal } = metrics;
  const lastSplit = metrics.splits.filter((split) => split.complete).at(-1);
  const numbers = new Intl.NumberFormat(metrics.locale, {
    maximumFractionDigits: 2,
  });
  const unitMeters = metrics.units === "mi" ? METERS_PER_MILE : 1000;
  const facts = [
    `Activity state: ${metrics.state}. Active timer (manual pauses excluded): ${display.activeTime}.`,
    `GPS quality: ${metrics.quality.status}. Warnings: ${metrics.quality.warnings.join(", ") || "none"}.`,
    `GPS distance: ${display.distance === null ? "unknown" : `${display.distance} ${display.distanceUnit}`}.`,
    `Average pace: ${display.averagePace === null ? "unknown" : `${display.averagePace} ${display.paceUnit}`}.`,
    `Current pace (20-second smoothed estimate): ${display.currentPace === null ? "unknown" : `${display.currentPace} ${display.paceUnit}`}.`,
    `Current speed: ${display.currentSpeed === null ? "unknown" : `${display.currentSpeed} ${display.speedUnit}`}.`,
  ];
  if (lastSplit) {
    const pace = formatPace(lastSplit.paceSecondsPerKm, metrics.units);
    facts.push(
      `Last completed ${metrics.units} split: ${lastSplit.index}; active time ${formatDuration(lastSplit.activeSeconds)}; pace ${pace === null ? "unknown" : `${pace} ${display.paceUnit}`}.`,
    );
  }
  if (goal) {
    const remaining =
      goal.kind === "duration"
        ? formatDuration(goal.remaining)
        : `${numbers.format(goal.remaining / unitMeters)} ${metrics.units}`;
    const target =
      goal.kind === "duration"
        ? formatDuration(goal.target)
        : `${numbers.format(goal.target / unitMeters)} ${metrics.units}`;
    const percent = goal.achieved
      ? 100
      : Math.min(99, Math.floor(goal.fraction * 100 + 1e-7));
    facts.push(
      `Personal ${goal.kind} goal: ${target}; ${percent} percent complete; ${remaining} remaining; achieved: ${goal.achieved}.`,
    );
    if (goal.kind === "distance" && goal.estimatedRemainingSeconds !== null) {
      facts.push(
        `Estimated remaining active time at the same average pace: ${formatDuration(goal.estimatedRemainingSeconds)}. This is an estimate, not a prediction or an instruction to maintain effort.`,
      );
    }
  }
  return facts.join("\n");
}

export function describeReportedActivity(
  distanceMeters: number,
  activeSeconds: number,
  units: Units,
  locale: string,
): string {
  const distance = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(distanceMeters / (units === "mi" ? METERS_PER_MILE : 1000));
  return `Active timer reported by the app: ${formatDuration(activeSeconds)}. GPS distance reported: ${distance} ${units}. GPS quality was not supplied; zero can mean unavailable. Current speed, current pace, splits, and goal progress are unknown.`;
}
