let allSnapshots = [];
let currentSnapshots = [];
let difficultyModeTimelineChart = null;
let difficultyModeTimelineExpandedChart = null;
let difficultyModeInteractionsWired = false;
let currentRange = "7";
let currentBasis = "unique";

if (typeof Chart !== "undefined") {
    Chart.defaults.font.size = 14;
    Chart.defaults.color = "#ddd";
}

const DIFFICULTY_MODE_COMBO_SPECS = [
    { key: "0|0", label: "Normal SC", color: "#3fa7ff" },
    { key: "0|1", label: "Normal HC", color: "#8ec9ff" },
    { key: "1|0", label: "Nightmare SC", color: "#f39c12" },
    { key: "1|1", label: "Nightmare HC", color: "#f5c26b" },
    { key: "2|0", label: "Hell SC", color: "#ff4d4f" },
    { key: "2|1", label: "Hell HC", color: "#c6c6c6" },
];


async function load() {

    let data = [];

    try {
        const response =
            await fetch("./data/activity/activity_history.json");

        data = await response.json();
    } catch (error) {
        const response =
            await fetch("./data/activity/activity_latest.json");

        const latest = await response.json();
        data = latest?.timestamp ? [latest] : [];
    }

    allSnapshots = Array.isArray(data) ? data : [];

    wireRangeButtons();
    wireBasisButtons();
    wireDifficultyModeTimelineInteractions();
    refreshCurrentSnapshots();
    redraw();

}

function wireBasisButtons() {
    document.querySelectorAll(".basis-btn").forEach(btn => {
        btn.onclick = () => {
            currentBasis = btn.dataset.basis;
            document.querySelectorAll(".basis-btn").forEach(button => {
                const active = button === btn;
                button.classList.toggle("active", active);
                button.setAttribute("aria-pressed", String(active));
            });
            redraw();
        };
    });
}


function wireRangeButtons() {

    document.querySelectorAll(".range-btn").forEach(btn => {

        btn.onclick = () => {

            document
                .querySelector(".range-btn.active")
                ?.classList.remove("active");

            btn.classList.add("active");

            currentRange = btn.dataset.days;
            console.log("Button clicked:", btn.dataset.days);
            refreshCurrentSnapshots();

            redraw();

        };

    });

}


function filterRange(data, days) {

    console.log("filterRange()");
    console.log("Requested range:", days);
    console.log("Snapshots:", data.length);

    if (days === "all") {
        console.log("Returning all snapshots");
        return [...data];
    }

    if (!data.length) {
        console.log("No data!");
        return [];
    }

    if (days === "corrected") {

        const cutoff = new Date("2026-07-19T16:00:00+00:00").getTime();

        console.log("Cutoff:",
            new Date(cutoff).toISOString(),
            cutoff);

        const filtered = data.filter(d => {

            const ts = new Date(d.timestamp).getTime();
            const keep = ts >= cutoff;

            console.log(
                d.timestamp,
                ts,
                keep ? "KEEP" : "DROP"
            );

            return keep;

        });

        console.log("Filtered count:", filtered.length);

        return filtered;

    }

    const newest = new Date(data.at(-1).timestamp).getTime();

    console.log("Newest:",
        new Date(newest).toISOString());

    const filtered = data.filter(d => {

        const age =
            (newest - new Date(d.timestamp).getTime()) / 86400000;

        const keep = age <= Number(days);

        console.log(
            d.timestamp,
            age.toFixed(2) + " days old",
            keep ? "KEEP" : "DROP"
        );

        return keep;

    });

    console.log("Filtered count:", filtered.length);

    return filtered;

}

function refreshCurrentSnapshots() {

    currentSnapshots = filterRange(
        allSnapshots,
        currentRange
    );

}


function mergeObjectCounts(snapshots, field) {

    const merged = {};

    snapshots.forEach(snapshot => {

        const values = snapshot[field] ?? {};

        Object.entries(values).forEach(([key, count]) => {
            merged[key] = (merged[key] ?? 0) + Number(count || 0);
        });

    });

    return merged;

}


function mergeArrayCounts(snapshots, field, nameKey = "name") {

    const merged = {};

    snapshots.forEach(snapshot => {

        const values = snapshot[field] ?? [];

        values.forEach(item => {
            const key = item?.[nameKey];
            if (!key)
                return;

            merged[key] = (merged[key] ?? 0) + Number(item.count || 0);
        });

    });

    return Object.entries(merged)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);

}


function average(arr) {

    const clean = arr.filter(v =>
        typeof v === "number" && !isNaN(v)
    );

    if (!clean.length)
        return 0;

    return clean.reduce((a, b) => a + b, 0) / clean.length;

}


function aggregateInteresting(snapshots) {

    const publicGamesPerSnapshot =
        snapshots.map(s => s.interesting?.public_games ?? 0);

    const uniqueNamesPerSnapshot =
        snapshots.map(s => s.interesting?.unique_names ?? 0);

    const avgNameLengthPerSnapshot =
        snapshots.map(s => s.interesting?.average_name_length ?? 0);

    const hasUniqueGameCounts = snapshots.length > 0 &&
        snapshots.every(s =>
            Number.isInteger(s.interesting?.unique_game_names) &&
            s.interesting.unique_game_names >= 0 &&
            Number.isInteger(s.interesting?.unique_game_starts) &&
            s.interesting.unique_game_starts >= 0
        );

    const uniqueGames = hasUniqueGameCounts
        ? snapshots[0].interesting.unique_game_names +
            snapshots.slice(1).reduce(
                (sum, s) => sum + s.interesting.unique_game_starts, 0
            )
        : null;

    return {
        snapshot_count: snapshots.length,
        total_public_games_observed:
            publicGamesPerSnapshot.reduce((sum, n) => sum + n, 0),
        unique_games: uniqueGames,
        avg_public_games_per_snapshot: Number(
            average(publicGamesPerSnapshot).toFixed(2)
        ),
        avg_unique_names: Number(
            average(uniqueNamesPerSnapshot).toFixed(2)
        ),
        avg_name_length: Number(
            average(avgNameLengthPerSnapshot).toFixed(2)
        ),
    };

}

function aggregateBreakdowns(snapshots, basis) {
    if (basis === "observations") {
        const difficulty = mergeObjectCounts(snapshots, "difficulty");
        if (difficulty["3"] !== undefined) {
            difficulty["2"] = (difficulty["2"] ?? 0) + difficulty["3"];
            delete difficulty["3"];
        }
        return {
            difficulty,
            mode: mergeObjectCounts(snapshots, "mode"),
            difficultyMode: mergeObjectCounts(snapshots, "difficulty_mode"),
            activities: mergeArrayCounts(snapshots, "activities"),
        };
    }

    const breakdowns = snapshots.map((snapshot, index) =>
        index === 0
            ? snapshot.unique_game_breakdown
            : snapshot.unique_game_start_breakdown
    );
    if (breakdowns.some(b =>
        !b || !b.difficulty_mode || !b.activities
    )) {
        return null;
    }

    const difficultyMode = mergeObjectCounts(breakdowns, "difficulty_mode");
    const difficulty = {};
    const mode = {};
    Object.entries(difficultyMode).forEach(([key, count]) => {
        const [difficultyKey, modeKey] = key.split("|");
        difficulty[difficultyKey] = (difficulty[difficultyKey] ?? 0) + count;
        mode[modeKey] = (mode[modeKey] ?? 0) + count;
    });
    const activityCounts = mergeObjectCounts(breakdowns, "activities");
    const activities = Object.entries(activityCounts)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);
    return { difficulty, mode, difficultyMode, activities };
}

function redraw() {

    const timestamp = document.getElementById("timestamp");

    document.getElementById("basisDescription").textContent =
        currentBasis === "unique"
            ? "Estimated unique games: each game is counted once per continuous appearance across captured snapshots."
            : "Snapshot observations: each captured appearance is counted, giving games present in more snapshots greater weight.";
    if (!currentSnapshots.length) {
        timestamp.textContent = "No data found for selected range.";
        document.getElementById("rangeStatus").textContent = "";
        document.getElementById("rightNowSummary").innerHTML = "No data.";
        document.getElementById("snapshotSummary").innerHTML = "No data.";
        document.getElementById("activities").innerHTML = "";
        document.getElementById("difficulty").innerHTML = "";
        document.getElementById("mode").innerHTML = "";
        document.getElementById("difficultyMode").innerHTML = "";
        document.getElementById("games").innerHTML = "";
        document.getElementById("stats").innerHTML = "";
        renderDifficultyModeTimeline([]);
        closeDifficultyModeModal();
        return;
    }

    const latest = currentSnapshots.at(-1);
    const first = currentSnapshots.at(0);

    timestamp.textContent =
        "Latest snapshot in range: " +
        new Date(latest.timestamp).toLocaleString();

    document.getElementById("rangeStatus").textContent =
        `Showing ${currentSnapshots.length} snapshots from ${new Date(first.timestamp).toLocaleDateString()} to ${new Date(latest.timestamp).toLocaleDateString()}.`;

    const breakdowns = aggregateBreakdowns(currentSnapshots, currentBasis);
    const games = mergeArrayCounts(currentSnapshots, "top_games");
    const interesting = aggregateInteresting(currentSnapshots);

    renderRightNowSummary(latest);
    if (breakdowns) {
        const { activities, difficulty, mode, difficultyMode } = breakdowns;
        renderSnapshotSummary(currentSnapshots, activities, difficulty, mode, interesting, currentBasis);
        renderActivities(activities);
        renderCounts("difficulty", difficulty);
        renderCounts("mode", mode);
        renderDifficultyMode(difficultyMode, currentBasis);
    } else {
        const message = "Estimated game breakdowns are unavailable for this range. Select snapshot observations or regenerate the activity data.";
        document.getElementById("snapshotSummary").textContent = message;
        ["activities", "difficulty", "mode", "difficultyMode"].forEach(id => {
            document.getElementById(id).textContent = message;
        });
    }
    renderDifficultyModeTimeline(currentSnapshots);
    renderGames(games.slice(0, 10));
    renderStats(interesting);

}

function renderRightNowSummary(latestSnapshot) {

    if (!latestSnapshot) {
        document.getElementById("rightNowSummary").innerHTML = "No data.";
        return;
    }

    const difficultyNames = {
        0: "Normal",
        1: "Nightmare",
        2: "Hell",
        null: "Unknown",
    };

    const modeNames = {
        0: "Softcore",
        1: "Hardcore",
        null: "Unknown",
    };

    const latestDifficultyEntries =
        Object.entries(latestSnapshot.difficulty || {});

    const latestModeEntries =
        Object.entries(latestSnapshot.mode || {});

    const topDifficulty = latestDifficultyEntries.length
        ? latestDifficultyEntries.sort((a, b) => b[1] - a[1])[0]
        : ["null", 0];

    const topMode = latestModeEntries.length
        ? latestModeEntries.sort((a, b) => b[1] - a[1])[0]
        : ["null", 0];

    const publicGames =
        Number(latestSnapshot.interesting?.public_games || 0);

    const uniqueNames =
        Number(latestSnapshot.interesting?.unique_names || 0);

    document.getElementById("rightNowSummary").innerHTML = `
        <div class="snapshot-line"><b>Latest Snapshot</b></div>
        <div class="snapshot-line muted">
            Latest captured snapshot: ${new Date(latestSnapshot.timestamp).toLocaleString()}
        </div>
        <ul>
            <li><b>${publicGames}</b> public games listed</li>
            <li><b>${uniqueNames}</b> unique game names visible</li>
            <li><b>${difficultyNames[topDifficulty[0]] ?? "Unknown"}</b> is the top difficulty (${topDifficulty[1]} games)</li>
            <li><b>${modeNames[topMode[0]] ?? "Unknown"}</b> is the top mode (${topMode[1]} games)</li>
        </ul>
    `;

}

function renderDifficultyModeTimeline(snapshots) {

    const canvas = document.getElementById("difficultyModeTimelineChart");

    if (!canvas || typeof Chart === "undefined")
        return;

    if (difficultyModeTimelineChart) {
        difficultyModeTimelineChart.destroy();
        difficultyModeTimelineChart = null;
    }

    if (!snapshots.length) {
        return;
    }

    difficultyModeTimelineChart = createDifficultyModeTimelineChart(
        canvas,
        snapshots,
        {
            title: "Games per Snapshot by Difficulty + Mode",
            pointRadius: 2,
            pointHoverRadius: 4,
            maintainAspectRatio: false,
        }
    );

}

function normalizeDifficulty(code) {
    const key = String(code);
    if (key === "3")
        return "2";
    if (key === "0" || key === "1" || key === "2")
        return key;
    return null;
}

function normalizeMode(code) {
    const key = String(code);
    if (key === "0" || key === "1")
        return key;
    return null;
}

function buildDifficultyModeTimelineData(snapshots) {

    const labels = snapshots.map(snapshot =>
        new Date(snapshot.timestamp).toLocaleString()
    );

    const seriesByCombo = Object.fromEntries(
        DIFFICULTY_MODE_COMBO_SPECS.map(spec => [spec.key, []])
    );

    snapshots.forEach(snapshot => {

        const counts = {
            "0|0": 0,
            "0|1": 0,
            "1|0": 0,
            "1|1": 0,
            "2|0": 0,
            "2|1": 0,
        };

        const difficultyMode = snapshot.difficulty_mode ?? {};

        Object.entries(difficultyMode).forEach(([key, value]) => {

            const [difficultyCode, modeCode] =
                String(key).split("|");

            const difficulty = normalizeDifficulty(difficultyCode);
            const mode = normalizeMode(modeCode);

            if (!difficulty || !mode)
                return;

            const comboKey = `${difficulty}|${mode}`;

            if (comboKey in counts)
                counts[comboKey] += Number(value || 0);

        });

        DIFFICULTY_MODE_COMBO_SPECS.forEach(spec => {
            seriesByCombo[spec.key].push(counts[spec.key]);
        });

    });

    const datasets = DIFFICULTY_MODE_COMBO_SPECS.map(spec => ({
        label: spec.label,
        data: seriesByCombo[spec.key],
        borderColor: spec.color,
        backgroundColor: spec.color,
        fill: false,
        tension: 0.2,
    }));

    return { labels, datasets };

}

function createDifficultyModeTimelineChart(canvas, snapshots, options = {}) {

    const { labels, datasets } =
        buildDifficultyModeTimelineData(snapshots);

    const pointRadius = options.pointRadius ?? 2;
    const pointHoverRadius = options.pointHoverRadius ?? 4;
    const title = options.title ?? "Games per Snapshot by Difficulty + Mode";
    const maintainAspectRatio = options.maintainAspectRatio ?? false;

    const tunedDatasets = datasets.map(dataset => ({
        ...dataset,
        pointRadius,
        pointHoverRadius,
    }));

    return new Chart(canvas, {
        type: "line",
        data: {
            labels,
            datasets: tunedDatasets,
        },
        options: {
            responsive: true,
            maintainAspectRatio,
            plugins: {
                legend: {
                    labels: {
                        color: "#ddd",
                    },
                    onClick(event, legendItem, legend) {
                        const chart = legend.chart;
                        const index = legendItem.datasetIndex;
                        const meta = chart.getDatasetMeta(index);

                        meta.hidden = meta.hidden === null
                            ? !chart.data.datasets[index].hidden
                            : null;

                        chart.update();
                    },
                },
                title: {
                    display: true,
                    text: title,
                    color: "#eee",
                },
                tooltip: {
                    mode: "index",
                    intersect: false,
                },
            },
            interaction: {
                mode: "nearest",
                axis: "x",
                intersect: false,
            },
            scales: {
                x: {
                    ticks: {
                        color: "#aaa",
                        maxRotation: 45,
                        minRotation: 45,
                    },
                    grid: {
                        color: "rgba(255, 255, 255, 0.08)",
                    },
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: "#aaa",
                    },
                    grid: {
                        color: "rgba(255, 255, 255, 0.08)",
                    },
                },
            },
        },
    });

}

function wireDifficultyModeTimelineInteractions() {

    if (difficultyModeInteractionsWired)
        return;

    difficultyModeInteractionsWired = true;

    const chartCard =
        document.getElementById("difficultyModeChartCard");

    const modal =
        document.getElementById("difficultyModeModal");

    const closeBtn =
        document.getElementById("closeDifficultyModeModal");

    const modalCanvas =
        document.getElementById("difficultyModeTimelineModalChart");

    chartCard?.addEventListener("click", openDifficultyModeModal);
    closeBtn?.addEventListener("click", closeDifficultyModeModal);
    modalCanvas?.addEventListener("dblclick", closeDifficultyModeModal);

    modal?.addEventListener("click", event => {
        if (event.target === modal)
            closeDifficultyModeModal();
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape")
            closeDifficultyModeModal();
    });

}

function openDifficultyModeModal() {

    if (!currentSnapshots.length)
        return;

    const modal = document.getElementById("difficultyModeModal");
    const stats = document.getElementById("difficultyModeModalStats");
    const canvas = document.getElementById("difficultyModeTimelineModalChart");

    if (!modal || !stats || !canvas || typeof Chart === "undefined")
        return;

    stats.textContent =
        `${currentSnapshots.length} snapshots in current range. ` +
        "Click legend labels to toggle series. Press Esc to close.";

    modal.classList.add("show");

    if (difficultyModeTimelineExpandedChart)
        difficultyModeTimelineExpandedChart.destroy();

    difficultyModeTimelineExpandedChart =
        createDifficultyModeTimelineChart(canvas, currentSnapshots, {
            title: "Difficulty + Mode Over Time (Expanded)",
            pointRadius: 3,
            pointHoverRadius: 5,
            maintainAspectRatio: false,
        });

    setTimeout(() => difficultyModeTimelineExpandedChart?.resize(), 200);

}

function closeDifficultyModeModal() {

    const modal = document.getElementById("difficultyModeModal");
    modal?.classList.remove("show");

    if (difficultyModeTimelineExpandedChart) {
        difficultyModeTimelineExpandedChart.destroy();
        difficultyModeTimelineExpandedChart = null;
    }

}

function renderDifficultyMode(values, basis) {

    const normalizeDifficulty = code => {
        const key = String(code);
        if (key === "3")
            return "2";
        if (key === "0" || key === "1" || key === "2")
            return key;
        return "null";
    };

    const normalizeMode = code => {
        const key = String(code);
        if (key === "0" || key === "1")
            return key;
        return "null";
    };

    const matrix = {
        "0": { "0": 0, "1": 0 },
        "1": { "0": 0, "1": 0 },
        "2": { "0": 0, "1": 0 },
    };

    Object.entries(values || {}).forEach(([key, count]) => {

        const [difficultyCode, modeCode] =
            String(key).split("|");

        const difficulty =
            normalizeDifficulty(difficultyCode);

        const mode =
            normalizeMode(modeCode);

        if (!matrix[difficulty] || mode === "null")
            return;

        matrix[difficulty][mode] += Number(count || 0);

    });

    const totalKnown =
        Object.values(matrix).reduce(
            (sum, modes) => sum + modes["0"] + modes["1"],
            0
        );

    if (!totalKnown) {
        document.getElementById("difficultyMode").innerHTML = `
            <div class="muted">
                No known difficulty and mode combinations in the selected range.
            </div>
        `;
        return;
    }

    const rows = [
        { code: "0", name: "Normal" },
        { code: "1", name: "Nightmare" },
        { code: "2", name: "Hell" },
    ];

    let html = "<div class='dist-grid'>";

    rows.forEach(row => {

        const sc = matrix[row.code]["0"];
        const hc = matrix[row.code]["1"];

        const scPct = totalKnown ? (sc / totalKnown * 100) : 0;
        const hcPct = totalKnown ? (hc / totalKnown * 100) : 0;

        html += `
            <div class="dist-row">
                <div class="dist-label">${row.name}</div>

                <div class="dist-bars">
                    <div class="dist-segment">
                        <div class="dist-segment-label">SC</div>
                        <div class="mini-bar">
                            <div
                                class="mini-bar-fill"
                                style="
                                    width:${scPct}%;
                                    background:#3fa7ff;
                                ">
                            </div>
                        </div>
                        <div class="dist-segment-value">
                            ${sc} (${scPct.toFixed(1)}%)
                        </div>
                    </div>

                    <div class="dist-segment">
                        <div class="dist-segment-label">HC</div>
                        <div class="mini-bar">
                            <div
                                class="mini-bar-fill"
                                style="
                                    width:${hcPct}%;
                                    background:#9e9e9e;
                                ">
                            </div>
                        </div>
                        <div class="dist-segment-value">
                            ${hc} (${hcPct.toFixed(1)}%)
                        </div>
                    </div>
                </div>
            </div>
        `;

    });

    html += `
        </div>
        <div class="dist-note">
            Percentages are across ${basis === "unique" ? "estimated games" : "snapshot observations"} with known difficulty and mode.
        </div>
    `;

    document.getElementById("difficultyMode").innerHTML = html;
}

function renderSnapshotSummary(snapshots, activities, difficulty, mode, interesting, basis = "unique") {

    if (!snapshots.length)
        return;

    const totalActivities =
        activities.reduce((s, a) => s + Number(a.count || 0), 0);

    const topActivity =
        [...activities].sort((a, b) => b.count - a.count)[0];

    const topDifficulty =
        Object.entries(difficulty)
            .sort((a, b) => b[1] - a[1])[0];

    const topMode =
        Object.entries(mode)
            .sort((a, b) => b[1] - a[1])[0];

    const difficultyNames = {
        0: "Normal",
        1: "Nightmare",
        2: "Hell",
        3: "Hell",
        null: "Unknown"
    };

    const modeNames = {
        0: "Softcore",
        1: "Hardcore",
        null: "Unknown"
    };

    const totalDifficulty = Object.values(difficulty).reduce((sum, count) => sum + count, 0);
    const totalMode = Object.values(mode).reduce((sum, count) => sum + count, 0);
    const unit = basis === "unique" ? "estimated games" : "snapshot observations";
    const spanHours =
        (
            new Date(snapshots.at(-1).timestamp) -
            new Date(snapshots.at(0).timestamp)
        ) / 3600000;

    document.getElementById("snapshotSummary").innerHTML = `
        <div class="snapshot-line">
            <b>${basis === "unique" ? "Estimated unique games" : "Snapshot observations"}</b>:
            ${topActivity ? `<b>${topActivity.name}</b> is the most common activity (${(topActivity.count / totalActivities * 100).toFixed(0)}%)` : "No classifiable activities in this range."}
            ${topDifficulty ? `&nbsp;&nbsp;•&nbsp;&nbsp; <b>${difficultyNames[topDifficulty[0]] ?? "Unknown"}</b> accounts for ${(topDifficulty[1] / totalDifficulty * 100).toFixed(0)}% of ${unit}` : ""}
        </div>

        <div class="snapshot-line">
            ${topMode ? `<b>${modeNames[topMode[0]] ?? "Unknown"}</b> accounts for ${(topMode[1] / totalMode * 100).toFixed(0)}% of ${unit} &nbsp;&nbsp;•&nbsp;&nbsp;` : ""}
            <b>${interesting.total_public_games_observed}</b> public games observed
            &nbsp;&nbsp;•&nbsp;&nbsp;
            <b>${interesting.unique_games ?? "Unavailable"}</b> estimated unique games
            &nbsp;&nbsp;•&nbsp;&nbsp;
            <b>${spanHours.toFixed(1)}h</b> covered
        </div>
    `;
}

function renderActivities(activities) {

    const icons = {
        Maps: "🗺️",
        Chaos: "⚔️",
        Baal: "👹",
        Cows: "🐄",
        Rush: "🚀",
        Trade: "💰",
        Uber: "🔥",
        DClone: "😈",
        Leveling: "📈",
        Uncategorized: "❓"
    };

    const colors = {
        Maps: "#00c853",
        Chaos: "#d32f2f",
        Baal: "#7b1fa2",
        Cows: "#8d6e63",
        Rush: "#1976d2",
        Trade: "#ff9800",
        Uber: "#e53935",
        DClone: "#424242",
        Leveling: "#43a047",
        Uncategorized: "#777"
    };

    const total =
        activities.reduce((s, a) => s + a.count, 0);

    let html = "<table class='count-table'>";

    activities.sort((a, b) => b.count - a.count);

    activities.forEach(a => {

        const pct =
            total ? a.count / total * 100 : 0;

        html += `
        <tr>

            <td>
<!--                ${icons[a.name] ?? "•"} ${a.name}-->
                ${a.name}
            </td>

            <td>

                <div class="mini-bar">

                    <div
                        class="mini-bar-fill"
                        style="
                            width:${pct}%;
                            background:${colors[a.name] ?? "#888"};
                        ">
                    </div>

                </div>

            </td>

            <td style="text-align:right; white-space:nowrap">

                ${a.count}
                <span class="muted">
                    (${pct.toFixed(1)}%)
                </span>

            </td>

        </tr>
        `;

    });

    html += "</table>";

    document.getElementById("activities").innerHTML =
        html;

}

function renderCounts(id, values) {

    const labels = {
        difficulty: {
            "0": { name: "Normal", color: "#5cb85c" },
            "1": { name: "Nightmare", color: "#f0ad4e" },
            "2": { name: "Hell", color: "#d9534f" },
            "null": { name: "Unknown", color: "black" },
        },
        mode: {
            "0": { name: "Softcore", color: "#5bc0de" },
            "1": { name: "Hardcore", color: "#777" },
            "null": { name: "Unknown", color: "black" },
        }
    };

    const order = {
        difficulty: ["0", "1", "2", "null"],
        mode: ["0", "1", "null"]
    };

    let entries = Object.entries(values);

    if (order[id]) {
        entries.sort(
            (a, b) =>
                order[id].indexOf(a[0]) -
                order[id].indexOf(b[0])
        );
    } else {
        entries.sort((a, b) => b[1] - a[1]);
    }

    const total = entries.reduce((s, [, c]) => s + c, 0);

    let html = "<table class='count-table'>";

    entries.forEach(([key, count]) => {

        const info =
            labels[id]?.[key] ??
            {
                name: capitalize(key),
                color: "#888"
            };

        const pct = total
            ? (count / total * 100)
            : 0;

        html += `
        <tr>
            <td>
                <span style="
                    display:inline-block;
                    width:10px;
                    height:10px;
                    border-radius:50%;
                    background:${info.color};
                    margin-right:6px;
                "></span>

                ${info.name}
            </td>

            <td>

                <div class="mini-bar">

                    <div class="mini-bar-fill"
                         style="
                            width:${pct}%;
                            background:${info.color};
                         ">
                    </div>

                </div>

            </td>

            <td style="text-align:right; white-space:nowrap;">

                ${count}
                <span class="muted">
                    (${pct.toFixed(1)}%)
                </span>

            </td>

        </tr>`;
    });

    html += "</table>";

    document.getElementById(id).innerHTML = html;
}

function renderGames(games) {

    let html =
        "<tr><th>Name</th><th>Games</th></tr>";

    games.forEach(g => {

        html += `
            <tr>
                <td>${g.name}</td>
                <td style="text-align:right">${g.count}</td>
            </tr>
        `;

    });

    document.getElementById("games").innerHTML = html;

}

function renderStats(stats) {

    document.getElementById("stats").innerHTML = `
          <p><b>${stats.snapshot_count}</b> snapshots in selected range</p>

          <p><b>${stats.total_public_games_observed}</b> total public games observed</p>

          <p><b>${stats.unique_games ?? "Unavailable"}</b> estimated unique games</p>

          <p>Average public games per snapshot:
              <b>${stats.avg_public_games_per_snapshot}</b></p>

<!--          <p>Average unique names per snapshot:
              <b>${stats.avg_unique_names}</b></p> -->

        <p>Average name length:
              <b>${stats.avg_name_length}</b></p>
    `;

}

function capitalize(str) {

    return str.charAt(0).toUpperCase() +
           str.slice(1);

}

load();