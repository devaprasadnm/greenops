async function getAIInsights(section, metrics) {
    try {
        console.log('Sending metrics for section:', section, metrics);
        
        const response = await fetch(`/api/insights/${section}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'hostName': window.location.hostname || 'localhost',
                'hostType': 'web'
            },
            body: JSON.stringify({ metrics: metrics })
        });

        const data = await response.json();

        if (!response.ok) {
            console.error('Server error:', data.error);
            throw new Error(data.error || `HTTP error! status: ${response.status}`);
        }

        // Return the full response object. It may contain .insights (text)
        // and/or .action_result (structured JSON for safe actions).
        return data;
    } catch (error) {
        console.error('Error fetching insights:', error);
        throw error;  // Propagate error to be handled by updateInsightsSection
    }
}

function updateInsightsSection(sectionId, metrics) {
    // Prefer a section-scoped container existing inside the view, otherwise create or reuse a per-section slot
    let insightElement = document.querySelector(`#${sectionId} .ai-insights-content`);
    const globalPanel = document.getElementById('aiInsightsContent');

    // If there's no per-section container inside the view, create a named slot under the global panel
    if (!insightElement) {
        if (!globalPanel) {
            console.warn('No AI insights container found (neither per-section nor global):', sectionId);
            return;
        }
        // ensure a dedicated child exists for this section
        const slotId = `aiInsights-${sectionId}`;
        let slot = document.getElementById(slotId);
        if (!slot) {
            slot = document.createElement('div');
            slot.id = slotId;
            slot.className = 'ai-insights-section';
            slot.style.display = 'none';
            // inner wrapper for content so selectors searching for .ai-insights-content still work
            const wrapper = document.createElement('div');
            wrapper.className = 'ai-insights-content';
            slot.appendChild(wrapper);
            globalPanel.appendChild(slot);
        }
        // use the wrapper as the insightElement
        insightElement = slot.querySelector('.ai-insights-content');
    }

    // Hide other per-section slots (if using global panel) and show only the current one
    if (globalPanel) {
        Array.from(globalPanel.querySelectorAll('.ai-insights-section')).forEach(s => {
            s.style.display = (s.id === `aiInsights-${sectionId}`) ? '' : 'none';
        });
    }

    // Render a nicer loader: centered card with spinner and message
    insightElement.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;padding:16px;border-radius:8px;background:#f6f9fb;border:1px solid #e3eef6;">
            <div style="width:48px;height:48px;display:flex;align-items:center;justify-content:center;">
                <div class="loading" style="width:36px;height:36px;border-width:4px;border-color:rgba(31,184,205,0.9) rgba(31,184,205,0.2) rgba(31,184,205,0.2) rgba(31,184,205,0.2);"></div>
            </div>
            <div style="flex:1;">
                <div style="font-weight:600;margin-bottom:6px;">Generating insights</div>
                <div style="color:#666;font-size:13px;">Our assistant is analyzing the selected filters and KPIs. This may take a few seconds.</div>
            </div>
        </div>
    `;

    getAIInsights(sectionId, metrics)
        .then(resp => {
            // resp may contain resp.insights (string) and/or resp.action_result (object)
            if (resp.action_result) {
                // If this action_result contains filters to apply, apply them in the UI
                    try {
                        const ar = resp.action_result;
                        const t = ar.type || ar.action || null;
                        const filtersObj = ar.filters || ar.params || ar.payload || ar;
                        if (t === 'set_filters' || filtersObj && (filtersObj.region || filtersObj.timePeriod || filtersObj.time_period || filtersObj.businessUnit || filtersObj.business_unit)) {
                            applyFiltersFromObject(filtersObj);
                        }
                    } catch (e) {
                        console.debug('Failed to apply filters from chat action_result', e);
                    }

                insightElement.innerHTML = actionResultToHtml(resp.action_result, sectionId);
                // If the server also returned natural language insights, include them below
                if (resp.insights) {
                    insightElement.innerHTML += '<div style="margin-top:12px;color:#333">' + resp.insights.replace(/\n/g, '<br>') + '</div>';
                }
                return;
            }

            // Fallback to textual insights when no action_result
            const text = resp.insights || 'No insights returned';
            insightElement.innerHTML = '<div class="ai-result">' + text.replace(/\n/g, '<br>') + '</div>';
        })
        .catch(error => {
            insightElement.innerHTML = '<div style="color:red;">Error generating insights. Please try again later.</div>';
            console.error(error);
        });
}

// Helper: convert an action_result object from the server to HTML
function actionResultToHtml(actionResult, sectionId) {
    try {
        if (!actionResult || typeof actionResult !== 'object') return '<div>No action result</div>';

        const type = actionResult.type || actionResult.action || 'result';

        if (type === 'filters' && Array.isArray(actionResult.filters)) {
            return '<div style="padding:8px">Available filters:<ul>' + actionResult.filters.map(f => '<li>' + f + '</li>').join('') + '</ul></div>';
        }

        if (type === 'preview' && Array.isArray(actionResult.rows)) {
            // render a small table preview
            const rows = actionResult.rows;
            const keys = Object.keys(rows[0] || {});
            const header = '<tr>' + keys.map(k => '<th style="text-align:left;padding:6px;border-bottom:1px solid #eee">' + k + '</th>').join('') + '</tr>';
            const body = rows.map(r => '<tr>' + keys.map(k => '<td style="padding:6px;border-bottom:1px solid #fafafa">' + (r[k] === null || r[k] === undefined ? '' : String(r[k])) + '</td>').join('') + '</tr>').join('');
            return '<div style="padding:8px;overflow:auto"><div style="font-weight:600;margin-bottom:8px">Preview</div><table style="border-collapse:collapse;max-width:100%">' + header + body + '</table></div>';
        }

        if (type === 'csv' && actionResult.filename && actionResult.content) {
            // create a download link for CSV content
            const blobUrl = URL.createObjectURL(new Blob([actionResult.content], { type: 'text/csv' }));
            return '<div style="padding:8px"><div style="font-weight:600;margin-bottom:6px">CSV export ready</div><a href="' + blobUrl + '" download="' + (actionResult.filename || 'export.csv') + '" style="color:#1B8FC9">Download ' + (actionResult.filename || 'export.csv') + '</a></div>';
        }

        if (type === 'summary' && actionResult.summary) {
            // summary is an object of key->value
            const rows = Object.entries(actionResult.summary).map(([k,v]) => '<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #f1f1f1"><div style="color:#666">' + k + '</div><div style="font-weight:600">' + String(v) + '</div></div>').join('');
            return '<div style="padding:8px"><div style="font-weight:600;margin-bottom:8px">Summary</div>' + rows + '</div>';
        }
        if (type === 'deltas' && actionResult.payload) {
            const rows = Object.entries(actionResult.payload).map(([k,v]) => {
                if (v && v.error) {
                    return '<tr><td style="padding:6px;border-bottom:1px solid #fafafa">' + escapeHtml(k) + '</td><td style="padding:6px;border-bottom:1px solid #fafafa" colspan="4">' + escapeHtml(v.error) + '</td></tr>';
                }
                const cur = (v.current !== null && v.current !== undefined) ? String(Number(v.current).toFixed(3)) : '';
                const prev = (v.previous !== null && v.previous !== undefined) ? String(Number(v.previous).toFixed(3)) : '';
                const absd = (v.delta !== null && v.delta !== undefined) ? String(Number(v.delta).toFixed(3)) : '';
                const pct = (v.delta_pct !== null && v.delta_pct !== undefined) ? (Number(v.delta_pct).toFixed(2) + '%') : '';
                const periods = (v.current_period && v.previous_period) ? (escapeHtml(v.current_period) + ' vs ' + escapeHtml(v.previous_period)) : '';
                return '<tr>' +
                    '<td style="padding:6px;border-bottom:1px solid #fafafa">' + escapeHtml(k) + '</td>' +
                    '<td style="padding:6px;border-bottom:1px solid #fafafa">' + periods + '</td>' +
                    '<td style="padding:6px;border-bottom:1px solid #fafafa">' + cur + '</td>' +
                    '<td style="padding:6px;border-bottom:1px solid #fafafa">' + absd + '</td>' +
                    '<td style="padding:6px;border-bottom:1px solid #fafafa">' + pct + '</td>' +
                    '</tr>';
            }).join('');
            return '<div style="padding:8px;overflow:auto"><div style="font-weight:600;margin-bottom:8px">KPI Deltas</div><table style="border-collapse:collapse;max-width:100%"><tr><th style="text-align:left;padding:6px;border-bottom:1px solid #eee">KPI</th><th style="text-align:left;padding:6px;border-bottom:1px solid #eee">Periods</th><th style="text-align:left;padding:6px;border-bottom:1px solid #eee">Current</th><th style="text-align:left;padding:6px;border-bottom:1px solid #eee">Delta</th><th style="text-align:left;padding:6px;border-bottom:1px solid #eee">% Change</th></tr>' + rows + '</table></div>';
        }

        // Generic fallback: pretty-print JSON
        return '<pre style="white-space:pre-wrap;padding:8px;background:#fafafa;border:1px solid #f0f4f7;border-radius:6px">' + escapeHtml(JSON.stringify(actionResult, null, 2)) + '</pre>';
    } catch (e) {
        console.error('Error rendering action result', e);
        return '<div style="color:red">Failed to render action result</div>';
    }
}

function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Apply a filters object to the UI and refresh views (safe, read-only)
function _applyFiltersFromObject(filters, forceApply = false) {
    try {
        if (!filters || typeof filters !== 'object') return;

        const timePeriod = filters.timePeriod || filters.time_period || filters.time || null;
        const region = filters.region || filters.Region || null;
        const businessUnit = filters.businessUnit || filters.business_unit || filters.business || null;

        if (timePeriod && document.getElementById('timePeriodFilter')) {
            document.getElementById('timePeriodFilter').value = timePeriod;
        }
        if (region && document.getElementById('regionFilter')) {
            document.getElementById('regionFilter').value = region;
        }
        if (businessUnit && document.getElementById('businessUnitFilter')) {
            document.getElementById('businessUnitFilter').value = businessUnit;
        }

        // Dispatch change events so any listeners react
        ['timePeriodFilter','regionFilter','businessUnitFilter'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.dispatchEvent(new Event('change', { bubbles: true }));
        });

        // Call existing page-level helpers if available
        if (typeof applyFilters === 'function') {
            try { applyFilters(); } catch (e) { console.debug('applyFilters failed', e); }
        }
        if (typeof refreshAllViews === 'function') {
            try { refreshAllViews(); } catch (e) { console.debug('refreshAllViews failed', e); }
        }

        // show a brief confirmation in the global AI panel if present
        const globalPanel = document.getElementById('aiInsightsContent');
        if (globalPanel) {
            const note = document.createElement('div');
            note.style.padding = '8px';
            note.style.marginTop = '8px';
            note.style.border = '1px solid #e6f4f8';
            note.style.background = '#f0fcff';
            note.style.borderRadius = '6px';
            const parts = [];
            if (region) parts.push('Region=' + region);
            if (timePeriod) parts.push('TimePeriod=' + timePeriod);
            if (businessUnit) parts.push('BusinessUnit=' + businessUnit);
            note.textContent = 'Filters applied: ' + (parts.length ? parts.join(', ') : 'none');
            globalPanel.prepend(note);
            setTimeout(() => { try { note.remove(); } catch (e) {} }, 6000);
        }
    } catch (e) {
        console.error('applyFiltersFromObject error', e);
    }
}

// Public wrapper that respects user preference for auto-apply
function applyFiltersFromObject(filters, forceApply = false) {
    try {
        const pref = getAutoApplyPref();
        if (!forceApply && !pref) {
            // Show suggestion banner in AI panel instead of auto-applying
            const globalPanel = document.getElementById('aiInsightsContent');
            if (globalPanel) {
                const wrapper = document.createElement('div');
                wrapper.style.padding = '10px';
                wrapper.style.marginTop = '8px';
                wrapper.style.border = '1px solid #f0f4f6';
                wrapper.style.background = '#fffaf0';
                wrapper.style.borderRadius = '6px';
                wrapper.innerHTML = '<div style="font-weight:600;margin-bottom:8px">Assistant suggested filters</div>';
                const list = document.createElement('div');
                const parts = [];
                if (filters.region) parts.push('Region: ' + filters.region);
                if (filters.timePeriod) parts.push('TimePeriod: ' + filters.timePeriod);
                if (filters.businessUnit) parts.push('BusinessUnit: ' + filters.businessUnit);
                list.innerHTML = '<div style="margin-bottom:8px">' + (parts.length ? parts.join('<br>') : 'No filters suggested') + '</div>';
                const actions = document.createElement('div');
                const applyBtn = document.createElement('button');
                applyBtn.textContent = 'Apply filters';
                applyBtn.style.marginRight = '8px';
                applyBtn.onclick = () => { _applyFiltersFromObject(filters, true); try { wrapper.remove(); } catch (e) {} };
                const dismissBtn = document.createElement('button');
                dismissBtn.textContent = 'Dismiss';
                dismissBtn.onclick = () => { try { wrapper.remove(); } catch (e) {} };
                actions.appendChild(applyBtn);
                actions.appendChild(dismissBtn);
                wrapper.appendChild(list);
                wrapper.appendChild(actions);
                globalPanel.prepend(wrapper);
                return;
            }
        }
        // proceed to actually apply when pref=true or forceApply=true
        _applyFiltersFromObject(filters, true);
    } catch (e) {
        console.error('applyFiltersFromObject wrapper error', e);
    }
}

// Auto-apply preference stored in localStorage
function getAutoApplyPref() {
    try {
        const raw = localStorage.getItem('assistant_auto_apply_filters_v1');
        if (raw === null) return false; // default off
        return raw === '1' || raw === 'true';
    } catch (e) { return false; }
}

function setAutoApplyPref(val) {
    try {
        localStorage.setItem('assistant_auto_apply_filters_v1', val ? '1' : '0');
    } catch (e) {}
}

// Inject a small toggle into the AI panel so users can opt-in to auto-apply
function initAutoApplyToggle() {
    try {
        const panel = document.getElementById('aiInsightsContent');
        if (!panel) return;
        // avoid duplicate
        if (document.getElementById('assistantAutoApplyToggle')) return;
        const container = document.createElement('div');
        container.id = 'assistantAutoApplyToggle';
        container.style.position = 'absolute';
        container.style.right = '14px';
        container.style.top = '14px';
        container.style.fontSize = '13px';
        container.innerHTML = '<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="assistantAutoApplyCheckbox" /> <span>Auto-apply assistant filters</span></label>';
        // ensure panel has relative positioning
        panel.style.position = panel.style.position || 'relative';
        panel.appendChild(container);

        const cb = document.getElementById('assistantAutoApplyCheckbox');
        cb.checked = getAutoApplyPref();
        cb.addEventListener('change', (e) => { setAutoApplyPref(e.target.checked); });
    } catch (e) { console.debug('initAutoApplyToggle error', e); }
}

// initialize toggle when DOM ready
document.addEventListener('DOMContentLoaded', () => { try { initAutoApplyToggle(); } catch (e) {} });

function showView(viewId) {
    // Remove 'active' class from all tabs
    document.querySelectorAll('.nav-tab').forEach(tab => tab.classList.remove('active'));

    // Add 'active' class to the clicked tab
    document.querySelector(`.nav-tab[onclick="showView('${viewId}')"]`).classList.add('active');

    // Hide all views
    document.querySelectorAll('.dashboard-view').forEach(view => view.style.display = 'none');

    // Show the selected view
    document.getElementById(`${viewId}View`).style.display = 'block';

    // When switching views, if we have per-section AI slots under the global panel, show only the relevant one
    try {
        const globalPanel = document.getElementById('aiInsightsContent');
        if (globalPanel) {
            const desired = document.getElementById(`aiInsights-${viewId}`);
            // hide all slots
            Array.from(globalPanel.querySelectorAll('.ai-insights-section')).forEach(s => s.style.display = 'none');
            if (desired) desired.style.display = '';
            // If no per-section slot exists, also clear the global panel to avoid stale insights showing for other tabs
            if (!desired) {
                // only clear if the global panel contains content not inside a per-section wrapper
                const hasPerSection = globalPanel.querySelector('.ai-insights-section');
                if (!hasPerSection) globalPanel.innerHTML = '';
            }
        }
    } catch (e) {
        // non-fatal
        console.debug('Error toggling AI insight slots on view change', e);
    }

    // If the user just opened the Value Chain view, ensure supplier/maturity charts are (re)initialized
    try {
        if (viewId === 'valuechain') {
            if (typeof refreshAllViews === 'function') {
                // refresh only will initialize the value chain charts when visible
                refreshAllViews();
            }
        }
    } catch (e) {
        console.debug('Error refreshing Value Chain charts on view change', e);
    }
}

// Collect current UI filters and KPI values, then request AI insights for the active view.
async function generateGeminiInsights() {
    try {
        const btn = document.querySelector('.refresh-btn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Generating insights...';
        }

        // Determine active view (the one with display != 'none' or class 'active')
        let activeViewEl = document.querySelector('.dashboard-view.active') ||
            Array.from(document.querySelectorAll('.dashboard-view')).find(v => {
                const s = window.getComputedStyle(v);
                return s.display !== 'none';
            });

        const section = activeViewEl ? activeViewEl.id.replace(/View$/, '') : 'summary';

        // Read basic filters from the UI (if present)
        const timePeriod = document.getElementById('timePeriodFilter')?.value || 'all';
        const region = document.getElementById('regionFilter')?.value || 'all';
        const businessUnit = document.getElementById('businessUnitFilter')?.value || 'all';

        // Read some visible KPI values (if present) to provide context to the AI
        function textOrNull(id) {
            const el = document.getElementById(id);
            return el ? el.innerText.trim() : null;
        }

        const metrics = {
            filters: { timePeriod, region, businessUnit },
            kpis: {
                carbonFootprint: textOrNull('carbonFootprint'),
                carbonChange: textOrNull('carbonChange'),
                costEfficiency: textOrNull('costEfficiency'),
                energyPerEmployee: textOrNull('energyPerEmployee'),
                targetProgress: textOrNull('targetProgress'),
                emissionPerApp: textOrNull('emissionPerApp'),
                renewableEnergy: textOrNull('renewableEnergy')
            }
        };

        // Use helper to call server and update the UI (updateInsightsSection will render its own loader)
        updateInsightsSection(section, metrics);

    } catch (err) {
        console.error('Error during generateGeminiInsights:', err);
        const aiPanel = document.getElementById('aiInsightsContent');
        if (aiPanel) aiPanel.innerHTML = 'Error generating insights. See console for details.';
    } finally {
        const btn = document.querySelector('.refresh-btn');
        if (btn) {
            btn.disabled = false;
            btn.textContent = '⚡ Generate Insights with Gemini';
        }
    }
}

// Simple export and UI helper functions for the top buttons
function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

async function exportReport(format) {
    try {
        const btns = document.querySelectorAll('.export-btn');
        btns.forEach(b => b.disabled = true);

        if (format === 'csv') {
            // Fetch combined data and create a multi-section CSV for quick export
            const res = await fetch('/api/data');
            if (!res.ok) throw new Error('Failed to fetch data for CSV export');
            const data = await res.json();

            // Helper to convert array of objects to CSV string
            function toCSV(rows) {
                if (!rows || !rows.length) return '';
                const keys = Object.keys(rows[0]);
                const header = keys.join(',');
                const lines = rows.map(r => keys.map(k => {
                    const v = r[k] === null || r[k] === undefined ? '' : String(r[k]).replace(/"/g, '""');
                    return '"' + v + '"';
                }).join(','));
                return header + '\n' + lines.join('\n');
            }

            let csvParts = [];
            if (data.summary_kpis) {
                csvParts.push('"SUMMARY_KPIS"');
                csvParts.push(toCSV(data.summary_kpis));
            }
            if (data.datacenters) {
                csvParts.push('\n"DATACENTERS"');
                csvParts.push(toCSV(data.datacenters));
            }
            if (data.applications) {
                csvParts.push('\n"APPLICATIONS"');
                csvParts.push(toCSV(data.applications));
            }

            const csv = csvParts.join('\n\n');
            downloadBlob('cio-sustainability-dashboard.csv', csv, 'text/csv');
            return;
        }

        if (format === 'pdf') {
            // Open a new window and print the current dashboard view as a quick PDF export
            const content = document.querySelector('main.dashboard-content') || document.body;
            const win = window.open('', '_blank');
            win.document.write('<html><head><title>Dashboard Export</title>');
            win.document.write('<link rel="stylesheet" href="' + window.location.origin + '/static/style.css" />');
            win.document.write('</head><body>');
            win.document.write(content.innerHTML);
            win.document.write('</body></html>');
            win.document.close();
            // Give the browser a moment to render before calling print
            setTimeout(() => { win.print(); win.close(); }, 800);
            return;
        }

        if (format === 'ppt') {
            // PPTX export isn't implemented client-side; fall back to PDF export
            alert('PPT export is not available in this lightweight demo. Falling back to PDF export.');
            exportReport('pdf');
            return;
        }

        console.warn('Unknown export format:', format);
    } catch (err) {
        console.error('Error exporting report:', err);
        alert('Failed to export report: ' + err.message);
    } finally {
        const btns = document.querySelectorAll('.export-btn');
        btns.forEach(b => b.disabled = false);
    }
}

function toggleBenchmarks() {
    const body = document.body;
    const toggleBtn = document.getElementById('benchmarkToggle');
    const isActive = body.classList.toggle('benchmarks-visible');
    if (toggleBtn) toggleBtn.textContent = isActive ? '📏 Hide Benchmarks' : '📏 Show Benchmarks';
    // Also toggle visibility of elements with class .benchmark if present
    document.querySelectorAll('.benchmark').forEach(el => {
        el.style.display = isActive ? '' : 'none';
    });
}

// ------------------ Chat Widget (floating) ------------------
// Adds a corner chat button and a panel to interact with the AI Sustainability Advisor.
function initChatWidget() {
    // Avoid double-init
    if (document.getElementById('sustainabilityChatButton')) return;

    // Inject minimal styles for the widget
    const style = document.createElement('style');
    style.innerHTML = `
        #sustainabilityChatButton { position: fixed; right: 20px; bottom: 20px; width:56px; height:56px; border-radius:28px; background:#1FB8CD; color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:0 6px 18px rgba(0,0,0,0.18); z-index:1200; }
        #sustainabilityChatPanel { position: fixed; right: 20px; bottom: 86px; width: 360px; max-width: calc(100% - 40px); height: 480px; background:#fff; border-radius:10px; box-shadow:0 12px 30px rgba(0,0,0,0.2); z-index:1200; display:none; flex-direction:column; overflow:hidden; }
        #sustainabilityChatPanel .header { background: linear-gradient(90deg,#1FB8CD,#153C6E); color:#fff; padding:10px 12px; display:flex; align-items:center; justify-content:space-between; }
        #sustainabilityChatPanel .messages { flex:1; padding:10px; overflow:auto; background:#fbfbfd; }
        #sustainabilityChatPanel .input { padding:8px; border-top:1px solid #eee; display:flex; gap:8px; }
        #sustainabilityChatPanel textarea { flex:1; resize:none; height:44px; padding:8px; border-radius:6px; border:1px solid #e6eef5; }
        .chat-bubble { max-width:80%; padding:8px 10px; margin:6px 0; border-radius:8px; display:inline-block; }
        .chat-bubble.user { background:#e6f7ff; color:#00303a; align-self:flex-end; }
        .chat-bubble.bot { background:#fff; border:1px solid #eef6fb; color:#073642; }
        .chat-loading { width:18px;height:18px;border-radius:50%;border:3px solid rgba(31,184,205,0.9);border-right-color:transparent;animation:spin 1s linear infinite;display:inline-block }
        @keyframes spin { to { transform: rotate(360deg); } }
    `;
    document.head.appendChild(style);

    // Button
    const btn = document.createElement('div');
    btn.id = 'sustainabilityChatButton';
    btn.title = 'Ask the AI Sustainability Advisor';
    btn.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 4h16v10H7l-3 3V4z" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    document.body.appendChild(btn);

    // Panel
    const panel = document.createElement('div');
    panel.id = 'sustainabilityChatPanel';
    panel.innerHTML = `
        <div class="header"><div style="font-weight:600">AI Sustainability Advisor</div><div style="font-size:12px;opacity:0.9">Ask for insights, actions, or explain charts</div></div>
        <div class="messages" id="sustainabilityChatMessages"></div>
        <div class="input">
            <textarea id="sustainabilityChatInput" placeholder="Ask me about emissions, datacenters, applications, suppliers..."></textarea>
            <button id="sustainabilityChatSend">Send</button>
        </div>
    `;
    document.body.appendChild(panel);

    // Event handlers
    btn.addEventListener('click', () => toggleChatPanel());
    document.getElementById('sustainabilityChatSend').addEventListener('click', () => {
        const ta = document.getElementById('sustainabilityChatInput');
        const text = ta.value.trim();
        if (!text) return;
        sendChatMessage(text);
        ta.value = '';
        ta.focus();
    });

    // allow Enter to send (shift+Enter for newline)
    document.getElementById('sustainabilityChatInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            document.getElementById('sustainabilityChatSend').click();
        }
    });

    // Load persisted history
    loadChatFromStorage();
}

function toggleChatPanel() {
    const panel = document.getElementById('sustainabilityChatPanel');
    if (!panel) return;
    panel.style.display = (panel.style.display === 'none' || panel.style.display === '') ? 'flex' : 'none';
}

function renderChatMessage(who, text, opts = {}) {
    const container = document.getElementById('sustainabilityChatMessages');
    if (!container) return;
    const wrapper = document.createElement('div');
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = (who === 'user') ? 'flex-end' : 'flex-start';
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble ' + (who === 'user' ? 'user' : 'bot');
    if (opts.loading) {
        bubble.innerHTML = '<span class="chat-loading" style="vertical-align:middle"></span> ' + (opts.text || 'Thinking...');
    } else {
        bubble.innerHTML = text.replace(/\n/g, '<br>');
    }
    wrapper.appendChild(bubble);
    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
}

async function sendChatMessage(text) {
    // render user message
    renderChatMessage('user', text);
    saveMessageToHistory({ who: 'user', text, ts: Date.now() });

    // render bot placeholder
    renderChatMessage('bot', 'Thinking...', { loading: true });

    try {
        // provide some context (current filters and visible KPIs)
        const timePeriod = document.getElementById('timePeriodFilter')?.value || null;
        const region = document.getElementById('regionFilter')?.value || null;
        const businessUnit = document.getElementById('businessUnitFilter')?.value || null;

        // Basic client-side intent parsing for safe actions (set_filters)
        // If the user writes something like "Apply Region = Europe" or "Set Time Period to previousMonth",
        // we detect it and include an explicit action in the metrics so the backend runs the safe handler.
        const metrics = {
            message: text,
            context: { timePeriod, region, businessUnit }
        };

        // Simple regex-based parser to catch common set-filter commands
        try {
            const lc = text.toLowerCase();
            const setFilters = {};

            // match patterns like: apply region = europe, set region to europe, region: europe
            // capture up to common stop words to avoid swallowing the rest of the sentence
            const regionMatch = text.match(/region\s*(?:=|:|to)?\s*([A-Za-z0-9\-\s]+?)(?:\s+(?:and\b|for\b|which\b|that\b|show\b|with\b|vs\b|compare\b)|\s*,|$)/i);
            if (regionMatch && regionMatch[1]) {
                let val = regionMatch[1].trim();
                // normalize whitespace
                val = val.replace(/\s+/g, ' ');
                if (val && !/^(apply|set|show|list)$/i.test(val)) {
                    // validate against the region select if present
                    const regionSelect = document.getElementById('regionFilter');
                    let matched = null;
                    if (regionSelect) {
                        const opts = Array.from(regionSelect.options).map(o => ({ v: o.value, t: (o.text || o.value).toLowerCase() }));
                        const lookup = val.toLowerCase();
                        // exact match on option text/value
                        matched = opts.find(o => o.t === lookup || o.v.toLowerCase() === lookup);
                        if (!matched) {
                            // fuzzy contains match (e.g., 'europe' inside 'Europe - EU')
                            matched = opts.find(o => o.t.includes(lookup) || o.v.toLowerCase().includes(lookup));
                        }
                    }
                    const fallbackRegions = ['europe','north america','apac','emea','latam','asia','americas'];
                    if (matched) {
                        setFilters.region = matched.v || matched.t;
                    } else if (fallbackRegions.includes(val.toLowerCase())) {
                        setFilters.region = val;
                    } else if (val.length > 0 && val.length <= 20 && /^[A-Za-z\s\-]+$/.test(val)) {
                        // short freeform token that looks like a region (accept it)
                        setFilters.region = val;
                    } else {
                        // ambiguous parsing: don't set region and prompt user instead
                        const clar = "I couldn't confidently identify a region from your request. Did you mean 'Europe'? Please confirm.";
                        const container = document.getElementById('sustainabilityChatMessages');
                        if (container && container.lastChild && container.lastChild.querySelector('.chat-bubble')) {
                            container.lastChild.querySelector('.chat-bubble').outerHTML = '<div class="chat-bubble bot">' + clar + '</div>';
                        } else {
                            renderChatMessage('bot', clar);
                        }
                        // stop processing and return early to let the user confirm
                        return;
                    }
                }
            }

            const timeMatch = text.match(/(time period|time_period|time|period)\s*(?:=|:|to)?\s*([A-Za-z0-9\- ]+)|previous month|last month|this month|lastquarter|last quarter/i);
            if (timeMatch) {
                // prefer explicit capture group if present
                const val = (timeMatch[2] || '').trim();
                if (val) setFilters.timePeriod = val.replace(/\s+/g, '');
                else if (/previous month/i.test(text) || /last month/i.test(text)) setFilters.timePeriod = 'previousMonth';
                else if (/this month/i.test(text)) setFilters.timePeriod = 'currentMonth';
                else if (/last quarter/i.test(text) || /lastquarter/i.test(text)) setFilters.timePeriod = 'lastQuarter';
            }

            const buMatch = text.match(/(business unit|business_unit|business)\s*(?:=|:|to)?\s*([A-Za-z0-9\- ]+)/i);
            if (buMatch && buMatch[2]) {
                setFilters.businessUnit = buMatch[2].trim();
            }

            // detect delta/display intent and KPI mentions
            let deltaIntent = false;
            const kpis = [];
            if (/\b(delta|deltas|vs previous month|vs previous|month-over-month|month over month|compare to previous)\b/i.test(text)) {
                deltaIntent = true;
            }
            // naive KPI extraction for common KPI names
            if (/total carbon|carbon footprint|total_carbon|carbon_tco2e/i.test(text)) kpis.push('total_carbon');
            if (/total energy|energy|total_energy|energy_kwh/i.test(text)) kpis.push('total_energy');
            if (/pue\b/i.test(text)) kpis.push('pue');
            // dedupe
            const uniqKpis = Array.from(new Set(kpis));

            // If user requested deltas / KPI view, prefer sending a compute_deltas action that includes filters
            if (deltaIntent && uniqKpis.length) {
                metrics.action = 'compute_deltas';
                metrics.params = Object.assign({}, setFilters || {});
                metrics.params.kpis = uniqKpis;
                // detect comparison period
                if (/previous month|last month|vs previous month/i.test(text)) metrics.params.comparison = 'previousMonth';
                else if (/same month last year|year over year|yoy/i.test(text)) metrics.params.comparison = 'yearAgo';
                else metrics.params.comparison = 'previousPeriod';

                renderChatMessage('bot', 'Detected request for KPI deltas: computing ' + uniqKpis.join(', ') + ' with comparison ' + metrics.params.comparison + (metrics.params.region ? ' for region=' + metrics.params.region : ''));
            } else if (Object.keys(setFilters).length) {
                metrics.action = 'set_filters';
                // server expects flat params (region, timePeriod, etc.) so send setFilters directly
                metrics.params = setFilters;

                // show an optimistic chat message indicating the detected action
                renderChatMessage('bot', 'Detected filter action: applying ' + Object.entries(setFilters).map(([k,v]) => k + '=' + v).join(', '));
            }
        } catch (parseErr) {
            console.debug('Filter parser error', parseErr);
        }

        // Use getAIInsights wrapper to call /api/insights/chat
        const resp = await getAIInsights('chat', metrics);

        // remove last loading bubble and append real reply
        const container = document.getElementById('sustainabilityChatMessages');
        const lastBubble = container && container.lastChild && container.lastChild.querySelector('.chat-bubble');

        // build HTML for the response: include textual insights and/or action_result rendering
        let html = '';
        if (resp) {
            if (resp.insights) {
                html += '<div>' + resp.insights.replace(/\n/g, '<br>') + '</div>';
            }
            if (resp.action_result) {
                // If action_result indicates filters to set, apply them
                try {
                    const ar = resp.action_result;
                    const t = ar.type || ar.action || null;
                    if (t === 'set_filters' || ar.filters || ar.params) {
                        applyFiltersFromObject(ar.filters || ar.params || ar);
                    }
                } catch (e) {
                    console.debug('Failed to apply filters from chat action_result', e);
                }
                html += actionResultToHtml(resp.action_result, 'chat');
            }
            if (!resp.insights && !resp.action_result) {
                html = 'No response';
            }
        } else {
            html = 'No response';
        }

        if (lastBubble) {
            lastBubble.outerHTML = '<div class="chat-bubble bot">' + html + '</div>';
        } else {
            renderChatMessage('bot', (resp && resp.insights) ? resp.insights : html);
        }

        // Persist a sensible plain-text summary to history if available
        const historyText = resp && (resp.insights || (resp.action_result && JSON.stringify(resp.action_result))); 
        saveMessageToHistory({ who: 'bot', text: historyText || 'No response', ts: Date.now() });
    } catch (err) {
        console.error('Chat error', err);
        const container = document.getElementById('sustainabilityChatMessages');
        if (container && container.lastChild) {
            container.lastChild.querySelector('.chat-bubble').outerHTML = '<div class="chat-bubble bot" style="color:red;">Error getting response</div>';
        }
    }
}

function saveMessageToHistory(msg) {
    try {
        const key = 'sustainabilityChatHistory_v1';
        const raw = localStorage.getItem(key) || '[]';
        const arr = JSON.parse(raw);
        arr.push(msg);
        // keep only last 100 messages
        const slice = arr.slice(-100);
        localStorage.setItem(key, JSON.stringify(slice));
    } catch (e) {
        // ignore
    }
}

function loadChatFromStorage() {
    try {
        const key = 'sustainabilityChatHistory_v1';
        const raw = localStorage.getItem(key) || '[]';
        const arr = JSON.parse(raw);
        const container = document.getElementById('sustainabilityChatMessages');
        if (!container) return;
        container.innerHTML = '';
        arr.forEach(m => renderChatMessage(m.who, m.text || ''));
    } catch (e) {
        // ignore
    }
}

// Initialize chat widget when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    try { initChatWidget(); } catch (e) { console.error('Failed to init chat widget', e); }
});
