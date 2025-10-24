async function fetchData(endpoint) {
    try {
        const response = await fetch(`/api/${endpoint}`);
        if (!response.ok) {
            throw new Error(`Failed to fetch ${endpoint} data`);
        }
        return await response.json();
    } catch (error) {
        console.error(error);
        return { error: true, message: `Failed to fetch ${endpoint} data` };
    }
}

// Load datacenter data, apply filters, and initialize datacenter-related charts/tables
async function loadDatacenterData() {
    try {
        // refresh filter state
        getFiltersFromUI();
        console.debug('loadDatacenterData using filters:', { ...currentFilters });

        const dcs = await fetchData('datacenter');
        if (!dcs || dcs.error) {
            const el = document.getElementById('pueChart');
            if (el) el.parentNode.innerHTML = '<div style="color:red;text-align:center;">No datacenter data available</div>';
            return;
        }

        // Normalize rows to an array
        let rows = Array.isArray(dcs) ? dcs : (dcs.data && Array.isArray(dcs.data) ? dcs.data : []);

        // Apply region filter if set
        if (currentFilters.region && currentFilters.region !== 'all') {
            rows = rows.filter(r => ((r.region || r.Region || '').toString().toLowerCase() === currentFilters.region.toLowerCase()));
        }

        // Apply time filter if rows include a 'month' field
        if (rows.length > 0 && rows[0].hasOwnProperty('month')) {
            rows = filterRowsByTimePeriod(rows, currentFilters.timePeriod);
        }

        // Group rows by datacenter_id and aggregate metrics
        const grouped = groupDatacenters(rows);

        // Initialize PUE chart using aggregated values (energy in MWh)
        initPueChart({
            datacenter_id: grouped.map(d => d.datacenter_id),
            energy: grouped.map(d => Number((d.totalEnergyKwh || 0) / 1000)),
            pue: grouped.map(d => Number(d.avgPue || 0))
        });

        // Initialize datacenter comparison chart using aggregated PUE
        initDatacenterComparisonChart({ datacenters: grouped.map(d => ({ datacenter_id: d.datacenter_id, pue: d.avgPue })) });

        // Populate datacenter table with aggregated rows
        populateDatacenterTable(grouped.map(d => ({
            Datacenter: d.datacenter_id,
            Region: d.region,
            PUE: Number(d.avgPue).toFixed(2),
            'Energy (kWh)': Number(d.totalEnergyKwh || 0),
            'Carbon (tCO₂e)': Number(d.totalCarbon || 0).toFixed(2),
            'Renewable %': Number(d.avgRenewable || 0).toFixed(0),
            'Idle %': Number(d.avgIdle || 0).toFixed(0),
            'Status': d.status
        })));

    } catch (err) {
        console.error('Error loading datacenter data', err);
    }
}

function initTrendChart(data) {
    createOrReplaceChart('trendChart', {
        type: 'line',
        data: {
            labels: data.labels,
            datasets: [{
                label: 'Carbon Footprint (tCO₂e)',
                data: data.values,
                borderColor: 'rgba(31, 184, 205, 1)',
                backgroundColor: 'rgba(31, 184, 205, 0.2)',
                tension: 0.4,
                fill: true
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                }
            },
            scales: {
                y: {
                    beginAtZero: false,
                    title: {
                        display: true,
                        text: 'tCO₂e'
                    }
                }
            }
        }
    });
}

function initRegionalChart(data) {
    createOrReplaceChart('regionalChart', {
        type: 'doughnut',
        data: {
            labels: data.labels,
            datasets: [{
                data: data.values,
                backgroundColor: ['#1FB8CD', '#FFC185', '#B4413C']
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'right'
                }
            }
        }
    });
}

function initProgressChart(data) {
    createOrReplaceChart('progressChart', {
        type: 'doughnut',
        data: {
            labels: data.labels,
            datasets: [{
                data: data.values,
                backgroundColor: ['#FFC107', '#E9ECEF'],
                circumference: 180,
                rotation: 270
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'right'
                }
            }
        }
    });
}

function initPueChart(data) {
    createOrReplaceChart('pueChart', {
        type: 'line',
        data: {
            labels: data.datacenter_id, // Updated to use datacenter_id for X-axis
            datasets: [
                {
                    label: 'Energy (MWh)',
                    data: data.energy,
                    borderColor: 'rgba(75, 192, 192, 1)',
                    backgroundColor: 'rgba(75, 192, 192, 0.2)',
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'PUE',
                    data: data.pue,
                    borderColor: 'rgba(153, 102, 255, 1)',
                    backgroundColor: 'rgba(153, 102, 255, 0.2)',
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            plugins: {
                legend: {
                    position: 'top',
                },
                title: {
                    display: true,
                    text: 'PUE vs Energy Trend'
                }
            },
            scales: {
                x: {
                    title: {
                        display: true,
                        text: 'Datacenter ID'
                    }
                },
                y: {
                    title: {
                        display: true,
                        text: 'Values'
                    }
                }
            }
        }
    });
}

// Group datacenter rows by datacenter_id and compute aggregates
function groupDatacenters(rows) {
    const map = {};
    rows.forEach(r => {
        const id = r.datacenter_id || r.Datacenter || r.datacenter || 'Unknown';
        if (!map[id]) {
            map[id] = {
                datacenter_id: id,
                region: r.region || r.Region || '',
                totalEnergyKwh: 0,
                totalCarbon: 0,
                pueValues: [],
                renewableValues: [],
                idleValues: []
            };
        }
        const entry = map[id];
        // energy may be in kWh or MWh; prefer energy_kwh then energy_mwh
        const energyKwh = (r.energy_kwh !== undefined) ? Number(r.energy_kwh) : ((r.energy_mwh !== undefined) ? Number(r.energy_mwh) * 1000 : (r.energy !== undefined ? Number(r.energy) : 0));
        entry.totalEnergyKwh += (isNaN(energyKwh) ? 0 : energyKwh);
        entry.totalCarbon += Number(r.carbon_tco2e || r.carbon || r['Carbon (tCO₂e)'] || 0) || 0;
        if (r.pue !== undefined) entry.pueValues.push(Number(r.pue));
        if (r.PUE !== undefined) entry.pueValues.push(Number(r.PUE));
        if (r.renewable_pct !== undefined) entry.renewableValues.push(Number(r.renewable_pct));
        if (r['Renewable %'] !== undefined) entry.renewableValues.push(Number(r['Renewable %']));
        if (r.idle_capacity_pct !== undefined) entry.idleValues.push(Number(r.idle_capacity_pct));
        if (r['Idle %'] !== undefined) entry.idleValues.push(Number(r['Idle %']));
    });

    const results = Object.values(map).map(e => {
        const avg = arr => (arr && arr.length) ? (arr.reduce((s, v) => s + v, 0) / arr.length) : 0;
        const avgPue = avg(e.pueValues);
        const avgRenew = avg(e.renewableValues);
        const avgIdle = avg(e.idleValues);
        const status = avgPue <= 1.3 ? 'Good' : (avgPue <= 1.4 ? 'Average' : 'Poor');
        return {
            datacenter_id: e.datacenter_id,
            region: e.region,
            totalEnergyKwh: e.totalEnergyKwh,
            totalCarbon: e.totalCarbon,
            avgPue: Number(avgPue.toFixed(2)),
            avgRenewable: Number(avgRenew.toFixed(1)),
            avgIdle: Number(avgIdle.toFixed(1)),
            status
        };
    });

    // Sort by datacenter id for stable order
    results.sort((a, b) => ('' + a.datacenter_id).localeCompare(b.datacenter_id));
    return results;
}

function initDatacenterComparisonChart(data) {
    createOrReplaceChart('datacenterComparisonChart', {
        type: 'bar',
        data: {
            labels: data.datacenters.map(dc => dc.datacenter_id),
            datasets: [
                {
                    label: 'PUE',
                    data: data.datacenters.map(dc => dc.pue),
                    backgroundColor: 'rgba(75, 192, 192, 0.2)',
                    borderColor: 'rgba(75, 192, 192, 1)',
                    borderWidth: 1
                },
                {
                    label: 'Benchmark (1.3)',
                    data: Array(data.datacenters.length).fill(1.3),
                    backgroundColor: 'rgba(255, 159, 64, 0.2)',
                    borderColor: 'rgba(255, 159, 64, 1)',
                    type: 'line'
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    max: 1.6,
                    title: {
                        display: true,
                        text: 'PUE'
                    }
                }
            }
        }
    });
}

function populateDatacenterTable(data) {
    const tableBody = document.getElementById('datacenterTable');
    tableBody.innerHTML = '';
    if (!data || !Array.isArray(data) || data.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 8;
        td.style.textAlign = 'center';
        td.textContent = 'No datacenter table data available';
        tr.appendChild(td);
        tableBody.appendChild(tr);
        return;
    }

    // If caller passed raw rows (not aggregated), group by datacenter first
    let rows = data;
    const looksLikeRaw = rows.length > 0 && (rows[0].hasOwnProperty('month') || rows[0].hasOwnProperty('energy_kwh'));
    if (looksLikeRaw) {
        rows = groupDatacenters(rows).map(d => ({
            Datacenter: d.datacenter_id,
            Region: d.region,
            PUE: Number(d.avgPue).toFixed(2),
            'Energy (kWh)': Number(d.totalEnergyKwh || 0).toFixed(0),
            'Carbon (tCO₂e)': Number(d.totalCarbon || 0).toFixed(2),
            'Renewable %': Number(d.avgRenewable || 0).toFixed(0),
            'Idle %': Number(d.avgIdle || 0).toFixed(0),
            'Status': d.status
        }));
    }

    // Expected column order: Datacenter, Region, PUE, Energy (kWh), Carbon (tCO₂e), Renewable %, Idle %, Status
    rows.forEach(row => {
        const tr = document.createElement('tr');
        const cols = [
            row['Datacenter'] || row.datacenter_id || row.datacenter || 'Unknown',
            row['Region'] || row.region || '',
            (row['PUE'] !== undefined ? row['PUE'] : (row.pue !== undefined ? Number(row.pue).toFixed(2) : '')),
            (row['Energy (kWh)'] !== undefined ? row['Energy (kWh)'] : (row.energy_kwh !== undefined ? Number(row.energy_kwh).toFixed(0) : '')),
            (row['Carbon (tCO₂e)'] !== undefined ? row['Carbon (tCO₂e)'] : (row.carbon_tco2e !== undefined ? Number(row.carbon_tco2e).toFixed(2) : '')),
            (row['Renewable %'] !== undefined ? row['Renewable %'] : (row.renewable_pct !== undefined ? Number(row.renewable_pct) : '')),
            (row['Idle %'] !== undefined ? row['Idle %'] : (row.idle_capacity_pct !== undefined ? Number(row.idle_capacity_pct) : '')),
            row['Status'] || row.status || ''
        ];

        cols.forEach(val => {
            const td = document.createElement('td');
            td.textContent = (val === null || val === undefined) ? '' : val;
            tr.appendChild(td);
        });
        tableBody.appendChild(tr);
    });
}

function initCloudProviderChart(data) {
    const providers = data.cloud_providers || {};
    createOrReplaceChart('cloudProviderChart', {
        type: 'pie',
        data: {
            labels: ['AWS', 'Azure', 'GCP'],
            datasets: [{
                data: [
                    (providers.aws && providers.aws.emissions_share_pct) || 0,
                    (providers.azure && providers.azure.emissions_share_pct) || 0,
                    (providers.gcp && providers.gcp.emissions_share_pct) || 0
                ],
                backgroundColor: ['rgba(75, 192, 192, 0.2)', 'rgba(255, 159, 64, 0.2)', 'rgba(54, 162, 235, 0.2)'],
                borderColor: ['rgba(75, 192, 192, 1)', 'rgba(255, 159, 64, 1)', 'rgba(54, 162, 235, 1)'],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'right'
                }
            },
            onClick: (event, elements) => {
                if (elements.length > 0) {
                    const index = elements[0].index;
                    const provider = ['AWS', 'Azure', 'GCP'][index];
                    alert(`Drilling down to ${provider} services...`);
                }
            }
        }
    });
}

async function initSciBenchmarkChart() {
    const data = await fetchData('sci-benchmark');
    if (!data) {
        console.error('Failed to fetch SCI Benchmark data');
        return;
    }
    const chartEl = document.getElementById('sciBenchmarkChart');
    if (!chartEl || data.error || !data.labels || !data.values) {
        if (chartEl) chartEl.parentNode.innerHTML = '<div style="color:red;text-align:center;">No data available for SCI Benchmark</div>';
        return;
    }
        createOrReplaceChart('sciBenchmarkChart', {
            type: 'bar',
            data: {
                labels: data.labels,
                datasets: [{
                    label: 'SCI Benchmark (gCO₂e/req)',
                    data: data.values,
                    backgroundColor: data.values.map(() => 'rgba(31, 184, 205, 0.6)'),
                    borderColor: data.values.map(() => 'rgba(31, 184, 205, 1)'),
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        position: 'top'
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        title: { display: true, text: 'gCO₂e/req' }
                    }
                }
            }
        });
}

// Initialize Cloud Provider, Supplier and Maturity charts
async function initSupplierChart(data) {
    // Accept several shapes (array, {data:[]}, {records:[]}) and tolerant key names
    let rows = [];
    if (!data) rows = [];
    else if (Array.isArray(data)) rows = data;
    else if (Array.isArray(data.data)) rows = data.data;
    else if (Array.isArray(data.records)) rows = data.records;
    else rows = [];

    const el = document.getElementById('supplierChart');
    if (!rows || rows.length === 0) {
        if (el) el.parentNode.innerHTML = '<div style="color:red;text-align:center;">No supplier data available</div>';
        return;
    }

    // Try to detect supplier name field and emissions field by scanning keys
    const sample = rows[0];
    const keys = Object.keys(sample || {});
    // Prefer an explicit 'supplier_name' field when present, otherwise fall back to a detected name-like key
    const supplierKey = keys.find(k => /^supplier_name$/i.test(k)) || keys.find(k => /supplier|name|company/i.test(k)) || keys[0];
    const emissKey = keys.find(k => /emiss|co2|carbon|tco2|t_co2/i.test(k)) || keys.find(k => /emissions|emission/i.test(k)) || keys.find(k => /amount|value|metric/i.test(k));

    const labels = rows.map(r => (r[supplierKey] || r.name || r.company || 'Unknown'));
    const values = rows.map(r => {
        let v = 0;
        if (emissKey && r[emissKey] !== undefined) v = r[emissKey];
        else v = r.emissions_tco2e || r.emissions || r['Emissions (tCO₂e)'] || r.emission_tco2e || 0;
        const num = Number(String(v).replace(/[^0-9.-]+/g, ''));
        return isNaN(num) ? 0 : num;
    });

    const sum = values.reduce((s, x) => s + (Number(x) || 0), 0);
    if (sum === 0) {
        if (el) el.parentNode.innerHTML = '<div style="color:gray;text-align:center;">No emission values found in supplier data</div>';
        return;
    }

    // Aggregate by supplier in case suppliers repeat
    const agg = {};
    rows.forEach((r, i) => {
        // use explicit supplier_name where available for stable grouping
        const name = (r.supplier_name || r[supplierKey] || r.name || r.company || 'Unknown').toString();
        const val = Number(values[i] || 0) || 0;
        agg[name] = (agg[name] || 0) + val;
    });

    const aggLabels = Object.keys(agg);
    const aggValues = aggLabels.map(l => agg[l]);

    // color palette
    const palette = [
        'rgba(54, 162, 235, 0.8)', 'rgba(255, 159, 64, 0.8)', 'rgba(255, 99, 132, 0.8)',
        'rgba(75, 192, 192, 0.8)', 'rgba(153, 102, 255, 0.8)', 'rgba(255, 205, 86, 0.8)'
    ];
    const bg = aggLabels.map((_, i) => palette[i % palette.length]);

    createOrReplaceChart('supplierChart', {
        type: 'pie',
        data: {
            labels: aggLabels,
            datasets: [{
                data: aggValues,
                backgroundColor: bg,
                borderColor: aggLabels.map(() => 'rgba(255,255,255,0.8)'),
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'right' } }
        }
    });
}

async function initMaturityChart(data) {
    // data expected to be an array of supplier records with a maturity field
    let rows = [];
    if (!data) rows = [];
    else if (Array.isArray(data)) rows = data;
    else if (Array.isArray(data.data)) rows = data.data;
    else rows = [];

    const el = document.getElementById('maturityChart');
    if (!rows || rows.length === 0) {
        if (el) el.parentNode.innerHTML = '<div style="color:red;text-align:center;">No maturity data available</div>';
        return;
    }

    // Build a map of supplier -> latest row (by month) so each supplier counts once
    const supplierMap = {};
    rows.forEach(r => {
        const name = r.supplier_name || r.supplier || r.name || r.company || 'Unknown';
        const month = r.month || r.date || null;
        if (!supplierMap[name]) {
            supplierMap[name] = { row: r, month };
        } else {
            // compare month strings (YYYY-MM expected) — pick later
            const existing = supplierMap[name].month;
            if (month && existing) {
                if (String(month) > String(existing)) supplierMap[name] = { row: r, month };
            } else if (month && !existing) {
                supplierMap[name] = { row: r, month };
            }
        }
    });

    // Normalize maturity labels to canonical categories
    const normalize = v => {
        if (!v && v !== 0) return 'Unknown';
        const s = String(v).toLowerCase();
        if (/high|3|advanced|mature/i.test(s)) return 'High';
        if (/medium|med|2|intermediate/i.test(s)) return 'Medium';
        if (/low|1|beginner|poor/i.test(s)) return 'Low';
        return 'Unknown';
    };

    const counts = { High: 0, Medium: 0, Low: 0, Unknown: 0 };
    Object.values(supplierMap).forEach(entry => {
        const r = entry.row;
        const raw = r.sustainability_maturity || r.sustainabilityMaturity || r.maturity || r.Maturity || r.sustainability_maturity || 'Unknown';
        const cat = normalize(raw);
        counts[cat] = (counts[cat] || 0) + 1;
    });

    // Horizontal bar: y axis categories, x axis counts
    const labels = ['High', 'Medium', 'Low', 'Unknown'];
    const values = labels.map(l => counts[l] || 0);
    const colors = { High: '#1FB8CD', Medium: '#FFC185', Low: '#B4413C', Unknown: '#8A2BE2' };
    const bg = labels.map(l => colors[l]);

    createOrReplaceChart('maturityChart', {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Suppliers',
                data: values,
                backgroundColor: bg,
                borderColor: bg,
                borderWidth: 1
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { beginAtZero: true, title: { display: true, text: 'Number of Suppliers' } },
                y: { title: { display: true, text: 'Sustainability Maturity' } }
            }
        }
    });
}
async function initDepartmentChart() {
    const data = await fetchData('department');
    if (!data) {
        console.error('Failed to fetch Department data');
        return;
    }
    console.log('Department Chart Data:', data); // Debug log
    createOrReplaceChart('departmentChart', {
        type: 'bar',
        data: {
            labels: data.labels,
            datasets: [{
                label: 'Department Emissions',
                data: data.values,
                backgroundColor: 'rgba(153, 102, 255, 0.2)',
                borderColor: 'rgba(153, 102, 255, 1)',
                borderWidth: 1
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top'
                }
            },
            scales: {
                x: {
                    beginAtZero: true
                }
            }
        }
    });
}

async function initDeviceChart() {
    const data = await fetchData('device');
    if (!data) {
        console.error('Failed to fetch Device data');
        return;
    }

    createOrReplaceChart('deviceChart', {
        type: 'doughnut',
        data: {
            labels: data.labels,
            datasets: [{
                label: 'Device Category Breakdown',
                data: data.values,
                backgroundColor: [
                    'rgba(255, 99, 132, 0.2)',
                    'rgba(54, 162, 235, 0.2)',
                    'rgba(255, 206, 86, 0.2)',
                    'rgba(75, 192, 192, 0.2)',
                    'rgba(153, 102, 255, 0.2)'
                ],
                borderColor: [
                    'rgba(255, 99, 132, 1)',
                    'rgba(54, 162, 235, 1)',
                    'rgba(255, 206, 86, 1)',
                    'rgba(75, 192, 192, 1)',
                    'rgba(153, 102, 255, 1)'
                ],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top'
                }
            }
        }
    });
}

async function initAppSciChart() {
    const data = await fetchData('applications');
    const raw = await fetchData('applications');
    const chartEl = document.getElementById('appSciChart');
    if (!raw || raw.error) {
        if (chartEl) chartEl.parentNode.innerHTML = '<div style="color:red;text-align:center;">No data available for Application SCI Performance</div>';
        return;
    }

    // Normalize rows
    let rows = Array.isArray(raw) ? raw : (raw.data && Array.isArray(raw.data) ? raw.data : []);

    // Apply time filter if present
    if (rows.length > 0 && rows[0].hasOwnProperty('month')) {
        rows = filterRowsByTimePeriod(rows, currentFilters.timePeriod);
    }

    // Apply business unit filter
    if (currentFilters.businessUnit && currentFilters.businessUnit !== 'all') {
        rows = rows.filter(r => (r.business_unit || r.businessUnit || r.unit || '').toString().toLowerCase() === currentFilters.businessUnit.toLowerCase());
    }

    // If API already returned grouped app rows (app_name present), use directly, else group by app_name
    let apps = rows;
    if (!(Array.isArray(rows) && rows.length > 0 && rows[0].hasOwnProperty('app_name'))) {
        const grouped = {};
        rows.forEach(r => {
            const name = r.app_name || r.application || r.app || 'Unknown';
            if (!grouped[name]) grouped[name] = { count: 0, sci: 0 };
            grouped[name].count += 1;
            grouped[name].sci += Number(r.sci_gco2e_per_request || r.sci || 0);
        });
        apps = Object.keys(grouped).map(name => ({
            app_name: name,
            sci_gco2e_per_request: grouped[name].sci / grouped[name].count
        }));
    }

    if (!apps || apps.length === 0) {
        if (chartEl) chartEl.parentNode.innerHTML = '<div style="color:red;text-align:center;">No data available for Application SCI Performance</div>';
        return;
    }

    createOrReplaceChart('appSciChart', {
        type: 'bar',
        data: {
            labels: apps.map(app => app.app_name),
            datasets: [{
                label: 'SCI (gCO₂e/req)',
                data: apps.map(app => app.sci_gco2e_per_request),
                backgroundColor: 'rgba(75, 192, 192, 0.2)',
                borderColor: 'rgba(75, 192, 192, 1)',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'top'
                }
            },
            scales: {
                y: {
                    beginAtZero: true
                }
            }
        }
    });
}

async function initAppBubbleChart() {
    const raw = await fetchData('applications');
    if (!raw || raw.error) {
        console.error('Failed to fetch Application Bubble Chart data');
        return;
    }

    // Normalize rows and apply filters
    let rows = Array.isArray(raw) ? raw : (raw.data && Array.isArray(raw.data) ? raw.data : []);
    if (rows.length > 0 && rows[0].hasOwnProperty('month')) {
        rows = filterRowsByTimePeriod(rows, currentFilters.timePeriod);
    }
    if (currentFilters.businessUnit && currentFilters.businessUnit !== 'all') {
        rows = rows.filter(r => (r.business_unit || r.businessUnit || r.unit || '').toString().toLowerCase() === currentFilters.businessUnit.toLowerCase());
    }

    if (!rows || rows.length === 0) {
        const el = document.getElementById('appBubbleChart');
        if (el) el.parentNode.innerHTML = '<div style="color:red;text-align:center;">No data available for Application Bubble Chart</div>';
        return;
    }

    // Build datasets (one point per app). If rows already aggregated per app, use it directly.
    const datasets = rows.map(app => ({
        label: app.app_name || app.application || app.app || 'Unknown',
        data: [{
            x: Number(app.monthly_cost_usd || app.cost || 0),
            y: Number(app.cpu_utilization_pct || app.cpu || 0),
            r: Number(app.monthly_emissions_tco2e || app.emissions || 0) / 10
        }],
        backgroundColor: 'rgba(75, 192, 192, 0.2)',
        borderColor: 'rgba(75, 192, 192, 1)',
        borderWidth: 1
    }));

    createOrReplaceChart('appBubbleChart', {
        type: 'bubble',
        data: { datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top' },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const app = context.raw;
                            return `Cost: $${app.x}, CPU: ${app.y}%, Emissions: ${app.r * 10} tCO₂e`;
                        }
                    }
                }
            },
            scales: {
                x: { title: { display: true, text: 'Monthly Cost (USD)' } },
                y: { title: { display: true, text: 'CPU Utilization (%)' } }
            }
        }
    });
}

// Call the function to load data when the page is ready
document.addEventListener('DOMContentLoaded', () => {
    loadDashboardData();
    loadDatacenterData();
    initSciBenchmarkChart(); // Initialize the SCI Benchmark chart
    initDepartmentChart(); // Initialize the Department Emissions chart
    initDeviceChart(); // Initialize the Device Category Breakdown chart
    initAppSciChart(); // Initialize the Application SCI chart
    initAppBubbleChart(); // Initialize the Application Bubble Chart
    populateAppTable(); // Populate the Application Efficiency Leaderboard
});

// Current filter state (read from UI selects)
const currentFilters = {
    timePeriod: document.getElementById('timePeriodFilter') ? document.getElementById('timePeriodFilter').value : 'lastYear',
    region: document.getElementById('regionFilter') ? document.getElementById('regionFilter').value : 'all',
    businessUnit: document.getElementById('businessUnitFilter') ? document.getElementById('businessUnitFilter').value : 'all'
};

function getFiltersFromUI() {
    const timePeriodEl = document.getElementById('timePeriodFilter');
    const regionEl = document.getElementById('regionFilter');
    const businessEl = document.getElementById('businessUnitFilter');
    currentFilters.timePeriod = timePeriodEl ? timePeriodEl.value : currentFilters.timePeriod;
    currentFilters.region = regionEl ? regionEl.value : currentFilters.region;
    currentFilters.businessUnit = businessEl ? businessEl.value : currentFilters.businessUnit;
    // debug: show current filter state
    console.debug('Filters updated:', { ...currentFilters });
    return { ...currentFilters };
}

// Apply the selected filters and refresh charts/tables
function applyFilters() {
    getFiltersFromUI();
    console.log('Applying filters', { ...currentFilters });
    // Re-run loading functions which will respect currentFilters
    refreshAllViews();
}

function refreshAllViews() {
    // Re-run data loaders and chart initializers to apply filters client-side
    loadDashboardData();
    loadDatacenterData();
    // Re-populate application table and charts
    populateAppTable();
    initAppSciChart();
    initAppBubbleChart();
    // Re-init cloud / supplier charts
    fetchData('cloud').then(cloud => { if (cloud && !cloud.error) initCloudProviderChart(cloud); });
    // Only initialize Value Chain charts if the Value Chain view is visible; otherwise remove any existing instances
    fetchData('valuechain').then(vc => {
        if (vc && !vc.error) {
            const vcEl = document.getElementById('valuechainView');
            const vcVisible = vcEl && (vcEl.style.display !== 'none' && vcEl.style.display !== '') || vcEl && vcEl.classList.contains('active');
            if (vcVisible) {
                initSupplierChart(vc);
                initMaturityChart(vc);
            } else {
                try { if (chartInstances['supplierChart']) { chartInstances['supplierChart'].destroy(); delete chartInstances['supplierChart']; } } catch(e) {}
                try { if (chartInstances['maturityChart']) { chartInstances['maturityChart'].destroy(); delete chartInstances['maturityChart']; } } catch(e) {}
            }
        }
    });
}

// Loads summary/region/progress charts
async function loadDashboardData() {
    try {
        // refresh filter state
        getFiltersFromUI();
        console.debug('loadDashboardData using filters:', { ...currentFilters });

        // Summary / Trend
        const summary = await fetchData('summary');
        if (summary && !summary.error) {
            const tp = currentFilters.timePeriod || 'lastYear';
            const sliced = applyTimeFilterToSeries(summary.labels, summary.values, tp);
            initTrendChart({ labels: sliced.labels, values: sliced.values });
        } else {
            const el = document.getElementById('trendChart');
            if (el) el.parentNode.innerHTML = '<div style="color:red;text-align:center;">No data available for Carbon Footprint Trend</div>';
        }

        // Regional breakdown (use datacenter data when region filter is applied)
        if (currentFilters.region && currentFilters.region !== 'all') {
            const dcs = await fetchData('datacenter');
            if (dcs && Array.isArray(dcs)) {
                const filtered = dcs.filter(r => (r.region || '').toLowerCase() === currentFilters.region.toLowerCase());
                const totalCarbon = filtered.reduce((s, r) => s + (Number(r.carbon_tco2e) || 0), 0);
                initRegionalChart({ labels: [currentFilters.region], values: [totalCarbon] });
            }
        } else {
            const regional = await fetchData('regional');
            if (regional && !regional.error) initRegionalChart(regional);
        }

        // Progress
        const progress = await fetchData('progress');
        if (progress && !progress.error) initProgressChart(progress);

        // Cloud and Value Chain
        const cloud = await fetchData('cloud');
        if (cloud && !cloud.error) initCloudProviderChart(cloud);

        const valuechain = await fetchData('valuechain');
        if (valuechain && !valuechain.error) {
            // Only initialize supplier/maturity charts when the Value Chain view is visible
            const vcEl = document.getElementById('valuechainView');
            const vcVisible = vcEl && (vcEl.style.display !== 'none' && vcEl.style.display !== '') || vcEl && vcEl.classList.contains('active');
            if (vcVisible) {
                initSupplierChart(valuechain);
                initMaturityChart(valuechain);
            } else {
                // Destroy any existing instances to avoid charts leaking into other views
                try { if (chartInstances['supplierChart']) { chartInstances['supplierChart'].destroy(); delete chartInstances['supplierChart']; } } catch(e) {}
                try { if (chartInstances['maturityChart']) { chartInstances['maturityChart'].destroy(); delete chartInstances['maturityChart']; } } catch(e) {}
            }
        }

        // Update KPI cards based on current filters
        updateKpis();

    } catch (err) {
        console.error('Error loading dashboard data', err);
    }
}

// Populate the Application Efficiency Leaderboard table
async function populateAppTable() {
    const data = await fetchData('applications');
    const tbody = document.getElementById('appTable');
    if (!tbody) return;

    tbody.innerHTML = '';
    if (!data || data.error) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 6;
        td.style.textAlign = 'center';
        td.textContent = 'No application data available';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
    }

    // Normalize rows and apply filters
    let rows = Array.isArray(data) ? data : (data.data && Array.isArray(data.data) ? data.data : []);
    if (rows.length > 0 && rows[0].hasOwnProperty('month')) {
        rows = filterRowsByTimePeriod(rows, currentFilters.timePeriod);
    }
    if (currentFilters.businessUnit && currentFilters.businessUnit !== 'all') {
        rows = rows.filter(r => (r.business_unit || r.businessUnit || r.unit || '').toString().toLowerCase() === currentFilters.businessUnit.toLowerCase());
    }

    // If API returned grouped rows (app_name present) assume it's already aggregated
    let apps = rows;
    if (!(rows.length > 0 && rows[0].hasOwnProperty('app_name')) && rows.length > 0) {
        const grouped = {};
        rows.forEach(r => {
            const name = r.app_name || r.application || r.app || 'Unknown';
            if (!grouped[name]) grouped[name] = { count: 0, sci: 0, cpu: 0, cost: 0, emissions: 0 };
            grouped[name].count += 1;
            grouped[name].sci += Number(r.sci_gco2e_per_request || r.sci || 0);
            grouped[name].cpu += Number(r.cpu_utilization_pct || r.cpu || 0);
            grouped[name].cost += Number(r.monthly_cost_usd || r.cost || 0);
            grouped[name].emissions += Number(r.monthly_emissions_tco2e || r.emissions || 0);
        });
        apps = Object.keys(grouped).map(name => ({
            app_name: name,
            sci_gco2e_per_request: grouped[name].sci / grouped[name].count,
            cpu_utilization_pct: grouped[name].cpu / grouped[name].count,
            monthly_cost_usd: grouped[name].cost,
            monthly_emissions_tco2e: grouped[name].emissions
        }));
    }

    // Render rows
    apps.forEach(app => {
        const tr = document.createElement('tr');

        const tdName = document.createElement('td');
        tdName.textContent = app.app_name || app.application || 'Unknown';
        tr.appendChild(tdName);

        const tdSci = document.createElement('td');
        tdSci.textContent = (app.sci_gco2e_per_request !== undefined) ? Number(app.sci_gco2e_per_request).toFixed(3) : '';
        tr.appendChild(tdSci);

        const tdCpu = document.createElement('td');
        tdCpu.textContent = (app.cpu_utilization_pct !== undefined) ? Number(app.cpu_utilization_pct).toFixed(1) + '%' : '';
        tr.appendChild(tdCpu);

        const tdCost = document.createElement('td');
        tdCost.textContent = (app.monthly_cost_usd !== undefined) ? '$' + Number(app.monthly_cost_usd).toLocaleString() : '';
        tr.appendChild(tdCost);

        const tdStatus = document.createElement('td');
        // derive simple status from SCI
        const sciVal = Number(app.sci_gco2e_per_request || 0);
        tdStatus.textContent = sciVal <= 0.2 ? 'Good' : (sciVal <= 0.3 ? 'Average' : 'High');
        tr.appendChild(tdStatus);

        const tdAction = document.createElement('td');
        const btn = document.createElement('button');
        btn.className = 'export-btn';
        btn.textContent = 'Optimize';
        btn.onclick = () => alert(`Open optimization suggestions for ${app.app_name || 'application'}`);
        tdAction.appendChild(btn);
        tr.appendChild(tdAction);

        tbody.appendChild(tr);
    });
}

// Helper: apply timePeriod to labels/values series. timePeriod: 'lastMonth'|'lastQuarter'|'lastYear'
function applyTimeFilterToSeries(labels = [], values = [], timePeriod = 'lastYear') {
    if (!Array.isArray(labels) || !Array.isArray(values) || labels.length !== values.length) return { labels, values };
    let n = 12;
    if (timePeriod === 'lastMonth') n = 1;
    else if (timePeriod === 'lastQuarter') n = 3;
    else if (timePeriod === 'lastYear') n = 12;
    const len = labels.length;
    if (len <= n) return { labels, values };
    return {
        labels: labels.slice(len - n),
        values: values.slice(len - n)
    };
}

// Helper: get sorted distinct months from dataset rows (expects 'month' field YYYY-MM)
function getDistinctMonthsSorted(rows) {
    const months = new Set();
    rows.forEach(r => { if (r.month) months.add(r.month); });
    return Array.from(months).sort();
}

// Helper: filter rows to last N months based on timePeriod
function filterRowsByTimePeriod(rows, timePeriod) {
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    let n = 12;
    if (timePeriod === 'lastMonth') n = 1;
    else if (timePeriod === 'lastQuarter') n = 3;
    else if (timePeriod === 'lastYear') n = 12;
    const months = getDistinctMonthsSorted(rows);
    const keep = new Set(months.slice(Math.max(0, months.length - n)));
    return rows.filter(r => keep.has(r.month));
}

// Global registry for active Chart.js instances keyed by canvas id
const chartInstances = {};

// Create or replace a Chart.js chart on a canvas by id. Destroys existing instance if present.
function createOrReplaceChart(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el) return null;
    try {
        if (chartInstances[canvasId]) {
            chartInstances[canvasId].destroy();
        }
    } catch (e) {
        console.warn('Error destroying previous chart for', canvasId, e);
    }
    const ctx = el.getContext('2d');
    const chart = new Chart(ctx, config);
    chartInstances[canvasId] = chart;
    return chart;
}

// Update KPI cards in the Summary view using /api/data (applies currentFilters)
async function updateKpis() {
    try {
        getFiltersFromUI();
        console.debug('updateKpis using filters:', { ...currentFilters });
        const data = await fetchData('data');
        if (!data || data.error) return;

        // summary_kpis is an array of rows from summary_kpis_data.csv
        let summaryRows = Array.isArray(data.summary_kpis) ? data.summary_kpis : [];
        summaryRows = summaryRows.slice().sort((a, b) => (a.month || '') > (b.month || '') ? 1 : -1);

        // Helper to compute percent change string
        function pctChangeString(curr, previous) {
            if (previous === null || previous === 0 || previous === undefined) return '';
            const diff = curr - previous;
            const pct = (diff / previous) * 100;
            const arrow = pct < 0 ? '↓' : '↑';
            return `${arrow} ${Math.abs(pct).toFixed(1)}% vs last month`;
        }

        // Default KPI values come from summary (last row after applying time filter)
        if (summaryRows.length > 0 && summaryRows[0].hasOwnProperty('month')) {
            let rows = filterRowsByTimePeriod(summaryRows, currentFilters.timePeriod);
            if (rows.length > 0) {
                const last = rows[rows.length - 1];
                const prev = rows.length > 1 ? rows[rows.length - 2] : null;

                const elCarbon = document.getElementById('carbonFootprint');
                if (elCarbon) elCarbon.textContent = Number(last.total_carbon_footprint_tco2e || last.total_carbon_footprint || 0).toLocaleString();
                const elCarbonChange = document.getElementById('carbonChange');
                if (elCarbonChange) elCarbonChange.textContent = prev ? pctChangeString(Number(last.total_carbon_footprint_tco2e || 0), Number(prev.total_carbon_footprint_tco2e || 0)) : '';

                const elCost = document.getElementById('costEfficiency');
                if (elCost) elCost.textContent = (last.cost_efficiency_pct !== undefined ? Number(last.cost_efficiency_pct) : '').toString() + '%';
                const elCostChange = document.getElementById('efficiencyChange');
                if (elCostChange) elCostChange.textContent = prev ? pctChangeString(Number(last.cost_efficiency_pct || 0), Number(prev.cost_efficiency_pct || 0)) : '';

                const elTarget = document.getElementById('targetProgress');
                if (elTarget) elTarget.textContent = (last.reduction_target_progress_pct !== undefined ? Number(last.reduction_target_progress_pct) + '%' : '');

                const elEnergy = document.getElementById('energyPerEmployee');
                if (elEnergy) elEnergy.textContent = (last.energy_per_employee_kwh !== undefined ? Number(last.energy_per_employee_kwh).toFixed(1) + ' kWh' : '');
                const elEnergyChange = document.getElementById('energyChange');
                if (elEnergyChange) elEnergyChange.textContent = prev ? pctChangeString(Number(last.energy_per_employee_kwh || 0), Number(prev.energy_per_employee_kwh || 0)) : '';

                const elEmissionApp = document.getElementById('emissionPerApp');
                if (elEmissionApp) elEmissionApp.textContent = (last.emission_per_app_gco2e !== undefined ? Number(last.emission_per_app_gco2e).toFixed(1) + ' gCO₂e' : '');
                const elEmissionAppChange = document.getElementById('appEmissionChange');
                if (elEmissionAppChange) elEmissionAppChange.textContent = prev ? pctChangeString(Number(last.emission_per_app_gco2e || 0), Number(prev.emission_per_app_gco2e || 0)) : '';

                const elRenew = document.getElementById('renewableEnergy');
                if (elRenew) elRenew.textContent = (last.renewable_energy_overall_pct !== undefined ? Number(last.renewable_energy_overall_pct) + '%' : '');
                const elRenewChange = document.getElementById('renewableChange');
                if (elRenewChange) elRenewChange.textContent = prev ? pctChangeString(Number(last.renewable_energy_overall_pct || 0), Number(prev.renewable_energy_overall_pct || 0)) : '';
            }
        }

        // If a region filter is active, override certain KPIs using datacenter aggregates for that region
        if (currentFilters.region && currentFilters.region !== 'all') {
            const dcs = Array.isArray(data.datacenters) ? data.datacenters : [];
            // filter region (case-insensitive). Support region option labels mapping (e.g., northAmerica -> North America)
            const mapRegion = r => {
                if (!r) return r;
                const m = r.toString().toLowerCase();
                if (m === 'northamerica' || m === 'north america' || m === 'na') return 'North America';
                if (m === 'europe') return 'Europe';
                if (m === 'apac') return 'APAC';
                if (m === 'latam') return 'LATAM';
                if (m === 'mea' || m === 'me' || m === 'middle east') return 'MEA';
                return r;
            };
            const desiredRegionLabel = mapRegion(currentFilters.region);
            let regionRows = dcs.filter(r => (r.region || '').toString().toLowerCase() === desiredRegionLabel.toString().toLowerCase());

            // If datacenter rows have month, apply time filter
            if (regionRows.length > 0 && regionRows[0].hasOwnProperty('month')) {
                regionRows = filterRowsByTimePeriod(regionRows, currentFilters.timePeriod);
            }

            if (regionRows.length > 0) {
                // Aggregate total carbon and energy
                const totalCarbon = regionRows.reduce((s, r) => s + (Number(r.carbon_tco2e) || 0), 0);
                const totalEnergyMWh = regionRows.reduce((s, r) => s + ((Number(r.energy_kwh) || 0) / 1000), 0);
                const avgPue = regionRows.reduce((s, r) => s + (Number(r.pue) || 0), 0) / regionRows.length;
                const avgRenew = regionRows.reduce((s, r) => s + (Number(r.renewable_pct) || 0), 0) / regionRows.length;

                const elCarbon = document.getElementById('carbonFootprint');
                if (elCarbon) elCarbon.textContent = Number(totalCarbon).toFixed(2).toLocaleString();
                const elCarbonChange = document.getElementById('carbonChange');
                // compute month-over-month for region: group by month
                const byMonth = {};
                regionRows.forEach(r => { const m = r.month || 'unknown'; byMonth[m] = (byMonth[m] || 0) + (Number(r.carbon_tco2e) || 0); });
                const months = Object.keys(byMonth).sort();
                if (months.length >= 2) {
                    const lastMonth = months[months.length - 1];
                    const prevMonth = months[months.length - 2];
                    elCarbonChange.textContent = pctChangeString(byMonth[lastMonth], byMonth[prevMonth]);
                }

                // update datacenter related KPIs (best-effort selectors)
                try {
                    const kpiCards = document.querySelectorAll('#datacenterView .kpi-card .kpi-value');
                    if (kpiCards && kpiCards.length >= 1) {
                        // first kpi-card is Average PUE
                        kpiCards[0].textContent = Number(avgPue).toFixed(2);
                    }
                    if (kpiCards && kpiCards.length >= 2) {
                        // second is Total Energy
                        kpiCards[1].textContent = Number(totalEnergyMWh).toFixed(0) + ' MWh';
                    }
                } catch (e) {
                    // ignore selector errors
                }

                const elRenew = document.getElementById('renewableEnergy');
                if (elRenew) elRenew.textContent = Number(avgRenew).toFixed(0) + '%';
            }
        }

    } catch (err) {
        console.error('Error updating KPIs', err);
    }
}
