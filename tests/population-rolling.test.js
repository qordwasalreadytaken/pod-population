const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8")
    .replace(/\(async function \(\) \{[\s\S]*\}\)\(\);\s*$/, "");
const elements = {};
const now = Date.parse("2026-12-18T12:00:00Z");
class FixedDate extends Date {
    static now() { return now; }
}
const context = vm.createContext({
    Chart: { defaults: { font: {} } },
    Date: FixedDate,
    document: {
        getElementById(id) {
            return elements[id] ??= { innerHTML: "" };
        },
    },
});
vm.runInContext(source, context);

function snapshot(timestamp, publicAverage, privateAverage, index) {
    return {
        timestamp,
        metrics: {
            avg_public_players_per_game: publicAverage,
            avg_private_players_per_game_est: privateAverage,
            introvert_index: index,
        },
    };
}

const snapshots = [
    snapshot("2026-12-11T11:59:59Z", 100, 100, 1),
    snapshot("2026-12-11T12:00:00Z", 2, null, 0.2),
    snapshot("2026-12-18T11:00:00Z", 4, 3, 0.6),
    snapshot("2026-12-18T12:00:01Z", 100, 100, 1),
];

test("averages only available values in the actual last seven days", () => {
    const result = context.calculateRollingStats(snapshots, now);
    assert.equal(result.snapshotCount, 2);
    assert.equal(result.sevenDayPublicOcc, 3);
    assert.equal(result.sevenDayPrivateOcc, 3);
    assert.equal(result.sevenDayIntrovert, 0.4);
});

test("reports missing data instead of a zero average", () => {
    const result = context.calculateRollingStats([
        snapshot("2026-12-18T11:00:00Z", null, null, null),
    ], now);
    assert.equal(result.sevenDayPublicOcc, null);
    context.renderRollingSummary([
        snapshot("2026-12-18T11:00:00Z", null, null, null),
    ]);
    assert.match(elements.rollingSummary.innerHTML, /Public: N\/A/);
    context.renderRollingSummary([snapshots[0]]);
    assert.match(elements.rollingSummary.innerHTML, /No snapshots are available/);
});

test("history range changes do not change the seven-day panel", () => {
    context.snapshots = snapshots;
    vm.runInContext(`
        allData = snapshots;
        currentData = [snapshots[2]];
        buildChartData = () => ({});
        renderCharts = () => {};
        renderSummary = () => {};
        renderRightNow = () => {};
        updateStatus = () => {};
        redrawDashboard();
    `, context);
    const first = elements.rollingSummary.innerHTML;
    vm.runInContext("currentData = snapshots; redrawDashboard();", context);
    assert.equal(elements.rollingSummary.innerHTML, first);
    assert.match(first, /Based on 2 snapshots/);
    assert.match(first, /Public: 3\.00 players\/game/);
    vm.runInContext("currentData = []; redrawDashboard();", context);
    assert.equal(elements.rollingSummary.innerHTML, first);
});
