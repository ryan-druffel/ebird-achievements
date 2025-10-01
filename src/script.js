// --- Flocks Page Logic ---
window.addEventListener('DOMContentLoaded', function() {
    const flockSelect = document.getElementById('flock-bird-select');
    const flockGraph = document.getElementById('flock-graph');
    const freqSlider = document.getElementById('flock-min-frequency');
    const freqValue = document.getElementById('flock-min-frequency-value');
    const maxNodesInput = document.getElementById('flock-max-nodes');
    if (flockSelect && flockGraph && freqSlider && freqValue && maxNodesInput) {
        const cached = localStorage.getItem('ebird_csv_data');
        if (!cached) {
            flockSelect.innerHTML = '<option value="">Upload CSV on Home</option>';
            return;
        }
        const rows = parseCSV(cached);
        if (rows.length < 2) {
            flockSelect.innerHTML = '<option value="">No data</option>';
            return;
        }
        const header = rows[0];
        const sciIdx = header.indexOf('Scientific Name');
        const comIdx = header.indexOf('Common Name');
        const subIdx = header.indexOf('Submission ID');
        if (sciIdx === -1 || comIdx === -1 || subIdx === -1) {
            flockSelect.innerHTML = '<option value="">CSV missing columns</option>';
            return;
        }
        // Build species list
        const speciesMap = {};
        for (let i = 1; i < rows.length; i++) {
            const sci = rows[i][sciIdx];
            const com = rows[i][comIdx];
            if (!sci) continue;
            if (!speciesMap[sci]) speciesMap[sci] = com;
        }
        // Populate select
        flockSelect.innerHTML = '<option value="">Select a bird...</option>';
        Object.entries(speciesMap).sort((a,b)=>a[1].localeCompare(b[1])).forEach(([sci, com]) => {
            flockSelect.innerHTML += `<option value="${encodeURIComponent(sci)}">${com} (${sci})</option>`;
        });

        // Build submissionID -> birds map
        const submissionMap = {};
        for (let i = 1; i < rows.length; i++) {
            const sub = rows[i][subIdx];
            const sci = rows[i][sciIdx];
            if (!sub || !sci) continue;
            if (!submissionMap[sub]) submissionMap[sub] = new Set();
            submissionMap[sub].add(sci);
        }

        // Bird co-occurrence counts
        const cooccur = {};
        for (const birds of Object.values(submissionMap)) {
            const arr = Array.from(birds);
            for (let i = 0; i < arr.length; i++) {
                for (let j = 0; j < arr.length; j++) {
                    if (i === j) continue;
                    const a = arr[i], b = arr[j];
                    if (!cooccur[a]) cooccur[a] = {};
                    cooccur[a][b] = (cooccur[a][b] || 0) + 1;
                }
            }
        }

        // Draw graph for selected bird
        function drawFlockGraph(centerSci) {
            if (!centerSci) { flockGraph.innerHTML = ''; return; }
            const minFreq = parseInt(freqSlider.value, 10) || 1;
            const maxNodes = Math.max(2, parseInt(maxNodesInput.value, 10) || 15);
            // 1st degree: birds seen with center
            let firstDegArr = Object.entries(cooccur[centerSci] || {}).filter(([_, count]) => count >= minFreq);
            // Sort by strongest connection
            firstDegArr.sort((a, b) => b[1] - a[1]);
            // Limit number of 1st degree nodes
            firstDegArr = firstDegArr.slice(0, maxNodes - 1); // -1 for center
            const firstDeg = Object.fromEntries(firstDegArr);
            // Find max count for color scaling
            const maxFirstDegCount = firstDegArr.length > 0 ? firstDegArr[0][1] : 1;
            // Build nodes and edges
            const nodes = [
                { id: centerSci, label: `${speciesMap[centerSci]}\n(${centerSci})`, color: '#4a90e2', font: { color: '#fff', size: 22, face: 'Segoe UI' }, shape: 'ellipse', borderWidth: 3 }
            ];
            const edges = [];
            // 1st degree nodes and edges to center
            Object.entries(firstDeg).forEach(([sci, count]) => {
                nodes.push({ id: sci, label: `${speciesMap[sci]}\n(${sci})`, color: '#b3c6e7', font: { color: '#222', size: 18 }, shape: 'ellipse', borderWidth: 2 });
                // Drastic thickness: width = 1 + 4 * sqrt(count), capped at 30
                const width = Math.min(1 + 4 * Math.sqrt(count), 30);
                // Color: scale relative to maxFirstDegCount
                const rel = Math.max(0, Math.min(1, count / maxFirstDegCount));
                // 0 = light blue, 1 = dark blue
                const colorVal = Math.round(184 - rel * 160); // 184 (light) to 24 (very dark)
                const color = `rgb(53,122,${colorVal})`;
                // Edge length: shorter for stronger connection (min 40, max 300)
                const length = 300 - 260 * rel;
                edges.push({ from: centerSci, to: sci, width, color: { color }, length });
            });
            // Add edges between first-degree nodes if they are seen together
            const firstDegKeys = Object.keys(firstDeg);
            // Find max count for first-degree-to-first-degree edges
            let maxEdgeCount = 1;
            for (let i = 0; i < firstDegKeys.length; i++) {
                for (let j = i + 1; j < firstDegKeys.length; j++) {
                    const sciA = firstDegKeys[i];
                    const sciB = firstDegKeys[j];
                    const count = (cooccur[sciA] && cooccur[sciA][sciB]) ? cooccur[sciA][sciB] : 0;
                    if (count > maxEdgeCount) maxEdgeCount = count;
                }
            }
            for (let i = 0; i < firstDegKeys.length; i++) {
                for (let j = i + 1; j < firstDegKeys.length; j++) {
                    const sciA = firstDegKeys[i];
                    const sciB = firstDegKeys[j];
                    const count = (cooccur[sciA] && cooccur[sciA][sciB]) ? cooccur[sciA][sciB] : 0;
                    if (count >= minFreq) {
                        // Drastic thickness: width = 1 + 3 * sqrt(count), capped at 20
                        const width = Math.min(1 + 3 * Math.sqrt(count), 20);
                        // Color: scale relative to maxEdgeCount
                        const rel = Math.max(0, Math.min(1, count / maxEdgeCount));
                        const colorVal = Math.round(184 - rel * 160); // 184 (light) to 24 (very dark)
                        const color = `rgb(53,122,${colorVal})`;
                        // Edge length: shorter for stronger connection (min 60, max 300)
                        const length = 300 - 240 * rel;
                        edges.push({ from: sciA, to: sciB, width, color: { color }, dashes: true, length });
                    }
                }
            }
            // Render with vis-network
            flockGraph.innerHTML = '';
            const container = document.createElement('div');
            container.style.width = '100%';
            container.style.height = '500px';
            flockGraph.appendChild(container);
            const network = new vis.Network(container, { nodes: new vis.DataSet(nodes), edges: new vis.DataSet(edges) }, {
                nodes: { shadow: true },
                edges: { shadow: true, smooth: { type: 'dynamic' } },
                physics: { stabilization: true, barnesHut: { gravitationalConstant: -30000, springLength: 120 } },
                layout: { improvedLayout: true },
                interaction: { hover: true, tooltipDelay: 120 }
            });
        }

        flockSelect.addEventListener('change', function() {
            const sci = decodeURIComponent(this.value);
            drawFlockGraph(sci);
        });
        freqSlider.addEventListener('input', function() {
            freqValue.textContent = freqSlider.value;
            const sci = decodeURIComponent(flockSelect.value);
            drawFlockGraph(sci);
        });
        maxNodesInput.addEventListener('input', function() {
            const sci = decodeURIComponent(flockSelect.value);
            drawFlockGraph(sci);
        });
    }
});
function readCSV() {
    const fileInput = document.getElementById('csvFile');
    const output = document.getElementById('output');
    if (!fileInput.files.length) {
        output.innerHTML = '<p style="color:red;">Please select a CSV file.</p>';
        return;
    }
    const file = fileInput.files[0];
    const reader = new FileReader();
    reader.onload = function(e) {
        const text = e.target.result;
        localStorage.setItem('ebird_csv_data', text);
        displayCSV(text, output);
    };
    reader.readAsText(file);
}


// Robust CSV parser that handles quoted fields with commas
function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    let i = 0;
    while (i < text.length) {
        const char = text[i];
        if (inQuotes) {
            if (char === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                cell += char;
            }
        } else {
            if (char === '"') {
                inQuotes = true;
            } else if (char === ',') {
                row.push(cell);
                cell = '';
            } else if (char === '\n' || char === '\r') {
                if (cell !== '' || row.length > 0) {
                    row.push(cell);
                    cell = '';
                    if (row.length > 1 || row[0] !== '') {
                        rows.push(row);
                    }
                    row = [];
                }
                // Handle \r\n
                if (char === '\r' && text[i + 1] === '\n') {
                    i++;
                }
            } else {
                cell += char;
            }
        }
        i++;
    }
    // Add last cell/row if needed
    if (cell !== '' || row.length > 0) {
        row.push(cell);
        if (row.length > 1 || row[0] !== '') {
            rows.push(row);
        }
    }
    return rows;
}

function displayCSV(csvText, outputElem) {
    const rows = parseCSV(csvText);
    if (rows.length === 0) {
        outputElem.innerHTML = '<p>No data found in CSV.</p>';
        return;
    }
    let html = '<table><thead><tr>';
    const headers = rows[0];
    headers.forEach(header => {
        html += `<th>${header.trim()}</th>`;
    });
    html += '</tr></thead><tbody>';
    for (let i = 1; i < rows.length; i++) {
        const cells = rows[i];
        html += '<tr>';
        cells.forEach(cell => {
            html += `<td>${cell.trim()}</td>`;
        });
        html += '</tr>';
    }
    html += '</tbody></table>';
    outputElem.innerHTML = html;
}

// On page load, check for cached CSV data and display if present
window.addEventListener('DOMContentLoaded', function() {
    const output = document.getElementById('output');
    if (output) {
        const cached = localStorage.getItem('ebird_csv_data');
        if (cached) {
            displayCSV(cached, output);
        }
    }
    // For subpages, you can use the cached data as needed
    const achievementsContent = document.getElementById('achievements-content');
    if (achievementsContent) {
        const cached = localStorage.getItem('ebird_csv_data');
        if (cached) {
            // Parse CSV and build achievements cards
            const rows = parseCSV(cached);
            if (rows.length < 2) {
                achievementsContent.innerHTML = '<p>No data found in CSV.</p>';
                return;
            }
            const header = rows[0];
            const sciIdx = header.indexOf('Scientific Name');
            const comIdx = header.indexOf('Common Name');
            const countIdx = header.indexOf('Count');
            const taxIdx = header.indexOf('Taxonomic Order');
            // Family type placeholder
            const famIdx = header.indexOf('Family');
            if (sciIdx === -1 || comIdx === -1 || countIdx === -1) {
                achievementsContent.innerHTML = '<p>CSV missing required columns.</p>';
                return;
            }
            // Aggregate by scientific name
            const speciesMap = {};
            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                const sci = row[sciIdx];
                const com = row[comIdx];
                let count = row[countIdx];
                const tax = taxIdx !== -1 ? row[taxIdx] : '';
                const fam = famIdx !== -1 ? row[famIdx] : '';
                if (!sci) continue;
                if (!speciesMap[sci]) {
                    speciesMap[sci] = { common: com, scientific: sci, total: 0, taxonomic: tax, family: fam };
                }
                if (count === undefined || count === null || count.trim() === '') count = '1';
                if (count.trim().toUpperCase() === 'X') count = '1';
                const num = parseInt(count, 10);
                speciesMap[sci].total += isNaN(num) ? 1 : num;
            }
            // Mastery thresholds and stars
            function getMasteryStar(total) {
                if (total >= 1000) return '🌟🌟🌟🌟🌟 <span class="mastery-label">True Sight</span>';
                if (total >= 200) return '🌟🌟🌟🌟 <span class="mastery-label">Eagle Eyed Enthusiast</span>';
                if (total >= 25) return '🌟🌟🌟 <span class="mastery-label">Regular Viewer</span>';
                if (total >= 5) return '🌟🌟 <span class="mastery-label">Satisfactory Spotter</span>';
                if (total >= 1) return '🌟 <span class="mastery-label">New Lifer</span>';
                return '';
            }

            // Filtering and sorting logic
            let speciesArr = Object.values(speciesMap);

            // Populate family filter
            const famSet = new Set();
            speciesArr.forEach(s => { if (s.family) famSet.add(s.family); });
            const famSelect = document.getElementById('filter-family');
            if (famSelect) {
                famSet.forEach(fam => {
                    if (fam && fam.trim()) {
                        const opt = document.createElement('option');
                        opt.value = fam;
                        opt.textContent = fam;
                        famSelect.appendChild(opt);
                    }
                });
            }

            function getMasteryLevel(total) {
                if (total >= 1000) return 5;
                if (total >= 200) return 4;
                if (total >= 25) return 3;
                if (total >= 5) return 2;
                if (total >= 1) return 1;
                return 0;
            }

            function filterAndSortAndRender() {
                const sortType = document.getElementById('sort-achievements')?.value || 'total';
                const masteryVal = document.getElementById('filter-mastery')?.value || 'all';
                const famVal = document.getElementById('filter-family')?.value || 'all';
                const nameVal = document.getElementById('filter-name')?.value?.toLowerCase() || '';
                let arr = [...speciesArr];
                // Filter by mastery
                if (masteryVal !== 'all') {
                    arr = arr.filter(s => getMasteryLevel(s.total).toString() === masteryVal);
                }
                // Filter by family
                if (famVal !== 'all') {
                    arr = arr.filter(s => (s.family || '') === famVal);
                }
                // Filter by name
                if (nameVal) {
                    arr = arr.filter(s => (s.common || '').toLowerCase().includes(nameVal) || (s.scientific || '').toLowerCase().includes(nameVal));
                }
                // Sort
                if (sortType === 'alpha') {
                    arr.sort((a, b) => a.common.localeCompare(b.common));
                } else if (sortType === 'family') {
                    arr.sort((a, b) => (a.family || '').localeCompare(b.family || ''));
                } else {
                    arr.sort((a, b) => b.total - a.total);
                }
                let html = '<div class="achievements-grid">';
                arr.forEach(species => {
                    const masteryLevel = getMasteryLevel(species.total);
                    html += `<div class="achievement-card mastery-${masteryLevel}">
                        <div class="mastery">${getMasteryStar(species.total)}</div>
                        <div class="common-name">${species.common}</div>
                        <div class="scientific-name">${species.scientific}</div>
                        <div class="count">Total Seen: <b>${species.total}</b></div>
                        <div class="taxonomic">Taxonomic Order: <b>${species.taxonomic || 'N/A'}</b></div>
                    </div>`;
                });
                html += '</div>';
                achievementsContent.innerHTML = html;
            }

            // Initial render
            filterAndSortAndRender();

            // Add event listeners for all filters and sort
            const sortSelect = document.getElementById('sort-achievements');
            const masterySelect = document.getElementById('filter-mastery');
            const famSelect2 = document.getElementById('filter-family');
            const nameInput = document.getElementById('filter-name');
            if (sortSelect) sortSelect.addEventListener('change', filterAndSortAndRender);
            if (masterySelect) masterySelect.addEventListener('change', filterAndSortAndRender);
            if (famSelect2) famSelect2.addEventListener('change', filterAndSortAndRender);
            if (nameInput) nameInput.addEventListener('input', filterAndSortAndRender);
        }
    }
    const birdStatsContent = document.getElementById('bird-stats-content');
    if (birdStatsContent) {
        const cached = localStorage.getItem('ebird_csv_data');
        if (cached) {
            // Parse CSV and build species list
            const rows = parseCSV(cached);
            if (rows.length < 2) {
                birdStatsContent.innerHTML = '<p>No data found in CSV.</p>';
                return;
            }
            const header = rows[0];
            const sciIdx = header.indexOf('Scientific Name');
            const comIdx = header.indexOf('Common Name');
            if (sciIdx === -1 || comIdx === -1) {
                birdStatsContent.innerHTML = '<p>CSV missing required columns.</p>';
                return;
            }
            // Group rows by scientific name
            const speciesMap = {};
            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                const sci = row[sciIdx];
                const com = row[comIdx];
                if (!sci) continue;
                if (!speciesMap[sci]) {
                    speciesMap[sci] = { common: com, scientific: sci, rows: [] };
                }
                speciesMap[sci].rows.push(row);
            }
            // Build species list
            let html = '<div class="bird-stats-list">';
            Object.values(speciesMap).sort((a, b) => a.common.localeCompare(b.common)).forEach((species, idx) => {
                html += `<div class="bird-species-item" data-sci="${encodeURIComponent(species.scientific)}" id="species-${idx}">
                    <div class="bird-species-header">
                        <span class="bird-common">${species.common}</span>
                        <span class="bird-scientific">${species.scientific}</span>
                        <button class="toggle-details" aria-expanded="false">Show Details</button>
                    </div>
                    <div class="bird-species-details" style="display:none;"></div>
                </div>`;
            });
            html += '</div>';
            birdStatsContent.innerHTML = html;

            // Add event listeners for toggling details
            const items = birdStatsContent.querySelectorAll('.bird-species-item');
            items.forEach(item => {
                const btn = item.querySelector('.toggle-details');
                const details = item.querySelector('.bird-species-details');
                btn.addEventListener('click', function() {
                    const expanded = btn.getAttribute('aria-expanded') === 'true';
                    if (expanded) {
                        details.style.display = 'none';
                        btn.textContent = 'Show Details';
                        btn.setAttribute('aria-expanded', 'false');
                    } else {
                        // Only build table if not already built
                        if (!details.innerHTML) {
                            // Find species by sci name
                            const sci = decodeURIComponent(item.getAttribute('data-sci'));
                            const species = speciesMap[sci];
                            let table = '<div class="bird-details-table-wrapper"><table class="bird-details-table"><thead><tr>';
                            header.forEach(h => { table += `<th>${h}</th>`; });
                            table += '</tr></thead><tbody>';
                            species.rows.forEach(row => {
                                table += '<tr>';
                                header.forEach((_, i) => { table += `<td>${row[i] || ''}</td>`; });
                                table += '</tr>';
                            });
                            table += '</tbody></table></div>';
                            details.innerHTML = table;
                        }
                        details.style.display = 'block';
                        btn.textContent = 'Hide Details';
                        btn.setAttribute('aria-expanded', 'true');
                    }
                });
            });
        }
    }
    const extraContent = document.getElementById('extra-content');
    if (extraContent) {
        const cached = localStorage.getItem('ebird_csv_data');
        if (cached) {
            extraContent.innerHTML = '<p>CSV data loaded! (You can now process and show extra features here.)</p>';
        }
    }
});
