const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "activity.js"), "utf8")
    .replace(/load\(\);\s*$/, "");
const elements = {};
const context = vm.createContext({
    document: {
        getElementById(id) {
            return elements[id] ??= { innerHTML: "" };
        },
    },
});
vm.runInContext(source, context);

function snapshot(names, starts) {
    return {
        timestamp: "2026-01-01T00:00:00Z",
        interesting: {
            unique_game_names: names,
            unique_game_starts: starts,
            public_games: names,
        },
    };
}

test("counts the first snapshot and new runs after gaps", () => {
    const snapshots = [
        snapshot(2, 2), snapshot(1, 0), snapshot(1, 0),
        snapshot(1, 0), snapshot(1, 0), snapshot(1, 0),
        snapshot(0, 0), snapshot(1, 1), snapshot(1, 0),
    ];
    assert.equal(context.aggregateInteresting(snapshots).unique_games, 3);
    assert.equal(context.aggregateInteresting(snapshots.slice(1, 6)).unique_games, 1);
    assert.equal(context.aggregateInteresting(snapshots.slice(5)).unique_games, 2);
    assert.equal(context.aggregateInteresting([snapshot(0, 0)]).unique_games, 0);
});

test("reports missing generated counts rather than inventing a value", () => {
    const stats = context.aggregateInteresting([snapshot(1, 1), { interesting: {} }]);
    assert.equal(stats.unique_games, null);
    context.renderStats(stats);
    assert.match(elements.stats.innerHTML, /Unavailable<\/b> estimated unique games/);
});

test("shows the count next to public games observed", () => {
    const snapshots = [snapshot(1, 1)];
    const stats = context.aggregateInteresting(snapshots);
    context.renderSnapshotSummary(
        snapshots, [{ name: "Other", count: 1 }], { 0: 1 }, { 0: 1 }, stats
    );
    assert.match(elements.snapshotSummary.innerHTML, /<b>1<\/b> public games observed/);
    assert.match(elements.snapshotSummary.innerHTML, /<b>1<\/b> estimated unique games/);
});

test("unique breakdowns use the first snapshot and subsequent starts only", () => {
    const breakdown = (difficultyMode, activities) => ({
        difficulty_mode: difficultyMode, activities,
    });
    const snapshots = [
        {
            unique_game_breakdown: breakdown({ "0|0": 1, "2|1": 1 }, { Cows: 1, Other: 1 }),
            unique_game_start_breakdown: breakdown({ "0|0": 1 }, { Cows: 1 }),
        },
        {
            unique_game_breakdown: breakdown({ "1|1": 1 }, { Maps: 1 }),
            unique_game_start_breakdown: breakdown({}, {}),
        },
        {
            unique_game_breakdown: breakdown({ "2|0": 1 }, { Baal: 1 }),
            unique_game_start_breakdown: breakdown({ "2|0": 1 }, { Baal: 1 }),
        },
    ];
    const all = context.aggregateBreakdowns(snapshots, "unique");
    assert.deepEqual({ ...all.difficulty }, { "0": 1, "2": 2 });
    assert.deepEqual({ ...all.mode }, { "0": 2, "1": 1 });
    assert.deepEqual({ ...all.difficultyMode }, { "0|0": 1, "2|1": 1, "2|0": 1 });
    assert.equal(all.activities.reduce((sum, item) => sum + item.count, 0), 3);
    const later = context.aggregateBreakdowns(snapshots.slice(1), "unique");
    assert.deepEqual({ ...later.difficultyMode }, { "1|1": 1, "2|0": 1 });
    assert.equal(context.aggregateBreakdowns([{}], "unique"), null);
});

test("observation breakdowns retain repeat appearances and normalize hell", () => {
    const snapshots = [
        { difficulty: { 3: 1 }, mode: { 0: 1 }, difficulty_mode: { "2|0": 1 }, activities: [{ name: "Cows", count: 1 }] },
        { difficulty: { 2: 1 }, mode: { 0: 1 }, difficulty_mode: { "2|0": 1 }, activities: [{ name: "Cows", count: 1 }] },
    ];
    const result = context.aggregateBreakdowns(snapshots, "observations");
    assert.deepEqual({ ...result.difficulty }, { "2": 2 });
    assert.deepEqual({ ...result.mode }, { "0": 2 });
    assert.equal(result.activities[0].count, 2);
});

test("summary labels the chosen basis and uses each breakdown's denominator", () => {
    const snapshots = [snapshot(1, 1)];
    const stats = context.aggregateInteresting(snapshots);
    context.renderSnapshotSummary(snapshots, [{ name: "Cows", count: 1 }], { 0: 2 }, { 1: 2 }, stats, "observations");
    assert.match(elements.snapshotSummary.innerHTML, /Game Appearances/);
    assert.match(elements.snapshotSummary.innerHTML, /100% of game appearances/);
    assert.doesNotMatch(elements.snapshotSummary.innerHTML, /200%/);
});

test("counting descriptions explain each choice even without snapshots", () => {
    vm.runInContext(`
        currentSnapshots = [];
        renderDifficultyModeTimeline = () => {};
        closeDifficultyModeModal = () => {};
        currentBasis = "unique";
        redraw();
    `, context);
    assert.match(elements.basisDescription.textContent, /three snapshots in a row counts as one estimated game/);
    vm.runInContext('currentBasis = "observations"; redraw();', context);
    assert.match(elements.basisDescription.textContent, /three snapshots counts as three appearances/);
});
