from flask import Flask, request, jsonify, render_template
from flask_cors import CORS
import requests
import os
import json
import logging
import pandas as pd

app = Flask(__name__)
CORS(app)

# Set up logging
logging.basicConfig(level=logging.DEBUG)
logger = logging.getLogger(__name__)

# Securely store your API key (best practice: set as environment variable)
# For now, we'll use it directly as per your note
GEMINI_API_KEY = "AIzaSyDCRMUJ7NbMEZd2f8b4vGWyXe3L-iCrcHg"

@app.before_request
def log_request_info():
    logger.debug(f"Headers: {request.headers}")
    logger.debug(f"Body: {request.get_data()}")

# Route for the main dashboard page
@app.route('/')
def dashboard():
    return render_template('index.html')

GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"


def get_ai_insights(section_data, section_name):
    try:
        # Prepare context for Gemini
        context = f"As an AI sustainability advisor, analyze the following {section_name} metrics and provide actionable insights and recommendations: {section_data}"
        
        # Call Gemini API
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY,
        }

        payload = {
            "contents": [{
                "parts": [{"text": context}]
            }]
        }

        response = requests.post(GEMINI_API_URL, headers=headers, json=payload)

        if response.status_code != 200:
            return f"Error getting insights: {response.text}"

        result = response.json()
        return result["candidates"][0]["content"]["parts"][0]["text"]

    except Exception as e:
        return f"Error: {str(e)}"

@app.route("/api/insights/<section>", methods=["POST"])
def generate_insights(section):
    try:
        if not request.is_json:
            logger.error("Request does not contain JSON data")
            return jsonify({"error": "Request must be JSON"}), 400

        data = request.get_json()
        if not data:
            logger.error("Empty JSON data received")
            return jsonify({"error": "No data provided"}), 400

        section_data = data.get("metrics")
        if section_data is None:
            logger.error("No metrics data in request")
            return jsonify({"error": "No metrics data provided"}), 400

        # Convert metrics to string if it's a dictionary
        if isinstance(section_data, dict):
            section_data = json.dumps(section_data, indent=2)
        
        # Get insights based on section
        logger.info(f"Generating insights for section: {section}")
        # If the payload includes an action intent, handle it server-side (safe, read-only actions)
        metrics = request.get_json().get('metrics') or {}
        action = None
        if isinstance(metrics, dict):
            action = metrics.get('action') or metrics.get('intent')

        action_result = None
        # Define mapping of safe actions
        if action:
            logger.info(f"Received action intent: {action}")
            try:
                if action == 'list_filters':
                    # Return available regions and time periods (derived from datacenter CSV)
                    try:
                        df = pd.read_csv('datacenter_infrastructure_data.csv')
                        regions = sorted(df['region'].dropna().unique().tolist()) if 'region' in df.columns else []
                    except Exception:
                        regions = []
                    action_result = { 'type': 'filters', 'payload': { 'timePeriods': ['lastMonth','lastQuarter','lastYear','custom'], 'regions': regions } }

                elif action == 'preview_section_data':
                    # params: { sectionName, limit }
                    params = metrics.get('params') or {}
                    sect = params.get('section') or section
                    limit = int(params.get('limit') or 10)
                    file_map = {
                        'summary': 'summary_kpis_data.csv',
                        'datacenter': 'datacenter_infrastructure_data.csv',
                        'cloud': 'cloud_finops_data.csv',
                        'workplace': 'digital_workplace_data.csv',
                        'applications': 'application_optimization_data.csv',
                        'valuechain': 'scope3_value_chain_data.csv'
                    }
                    fn = file_map.get(sect)
                    if fn and os.path.exists(fn):
                        df = pd.read_csv(fn)
                        action_result = { 'type': 'preview', 'payload': df.head(limit).to_dict(orient='records') }
                    else:
                        action_result = { 'type': 'preview', 'payload': [] }

                elif action == 'export_csv':
                    # Create a combined CSV (safe, read-only) and return as text content
                    parts = []
                    try:
                        if os.path.exists('summary_kpis_data.csv'):
                            df = pd.read_csv('summary_kpis_data.csv')
                            parts.append(('SUMMARY_KPIS', df))
                        if os.path.exists('datacenter_infrastructure_data.csv'):
                            df = pd.read_csv('datacenter_infrastructure_data.csv')
                            parts.append(('DATACENTERS', df))
                        if os.path.exists('application_optimization_data.csv'):
                            df = pd.read_csv('application_optimization_data.csv')
                            parts.append(('APPLICATIONS', df))
                        # build CSV string
                        out_sections = []
                        for title, df in parts:
                            csv_text = df.to_csv(index=False)
                            out_sections.append(f'"{title}"')
                            out_sections.append(csv_text)
                        csv_combined = '\n\n'.join(out_sections)
                        action_result = { 'type': 'csv', 'filename': 'cio-sustainability-dashboard.csv', 'content': csv_combined }
                    except Exception as e:
                        logger.exception('Error building export CSV')
                        action_result = { 'type': 'csv', 'filename': 'cio-sustainability-dashboard.csv', 'content': '' }

                elif action == 'set_filters':
                    # Read-only echo: validate incoming filter params and return computed small aggregation
                    params = metrics.get('params') or {}
                    # Support both flat params and nested { filters: { ... } }
                    if not params:
                        params = {}
                    if 'filters' in params and isinstance(params.get('filters'), dict):
                        flat = params.get('filters')
                    else:
                        flat = params
                    region = flat.get('region')
                    timePeriod = flat.get('timePeriod') or flat.get('time_period')
                    # compute region aggregates if region provided
                    agg = {}
                    try:
                        if region and os.path.exists('datacenter_infrastructure_data.csv'):
                            df = pd.read_csv('datacenter_infrastructure_data.csv')
                            df_region = df[df['region'].fillna('').str.lower() == str(region).lower()]
                            total_carbon = float(df_region['carbon_tco2e'].fillna(0).sum()) if 'carbon_tco2e' in df_region.columns else 0
                            total_energy_mwh = float(df_region['energy_kwh'].fillna(0).sum())/1000 if 'energy_kwh' in df_region.columns else 0
                            avg_pue = float(df_region['pue'].dropna().astype(float).mean()) if 'pue' in df_region.columns and not df_region['pue'].dropna().empty else None
                            agg = { 'total_carbon_tco2e': total_carbon, 'total_energy_mwh': total_energy_mwh, 'avg_pue': avg_pue }
                    except Exception:
                        agg = {}
                    action_result = { 'type': 'filters_applied', 'payload': { 'region': region, 'timePeriod': timePeriod, 'aggregation': agg } }

                elif action == 'compute_deltas':
                    # Compute month-over-month deltas for requested KPIs within optional region
                    params = metrics.get('params') or {}
                    # support nested filters too
                    if 'filters' in params and isinstance(params.get('filters'), dict):
                        flat = params.get('filters')
                    else:
                        flat = params
                    region = flat.get('region')
                    kpis = flat.get('kpis') or flat.get('metrics') or []
                    comparison = flat.get('comparison') or 'previousMonth'
                    deltas = {}
                    try:
                        # Prefer datacenter granularity if available and contains a month column
                        fn = 'datacenter_infrastructure_data.csv'
                        if os.path.exists(fn):
                            df = pd.read_csv(fn)
                            if 'month' in df.columns:
                                df['month'] = df['month'].astype(str)
                                months = sorted(df['month'].dropna().unique())
                                if len(months) >= 2:
                                    current = months[-1]
                                    previous = months[-2]
                                    base = df.copy()
                                    if region:
                                        base = base[base['region'].fillna('').str.lower() == str(region).lower()]
                                    for k in kpis:
                                        if 'carbon' in k:
                                            col = 'carbon_tco2e' if 'carbon_tco2e' in base.columns else None
                                        elif 'energy' in k:
                                            col = 'energy_kwh' if 'energy_kwh' in base.columns else None
                                        elif 'pue' in k:
                                            col = 'pue' if 'pue' in base.columns else None
                                        else:
                                            col = None
                                        if col:
                                            cur_val = float(base[base['month'] == current][col].fillna(0).sum())
                                            prev_val = float(base[base['month'] == previous][col].fillna(0).sum())
                                            abs_delta = cur_val - prev_val
                                            pct = (abs_delta / prev_val * 100) if prev_val else None
                                            deltas[k] = { 'current': cur_val, 'previous': prev_val, 'delta': abs_delta, 'delta_pct': pct, 'current_period': current, 'previous_period': previous }
                                        else:
                                            deltas[k] = { 'error': 'KPI column not found for ' + k }
                                else:
                                    # not enough months
                                    for k in kpis:
                                        deltas[k] = { 'error': 'Not enough time periods in data' }
                            else:
                                # fall back to summary_kpis_data.csv for global totals
                                sfn = 'summary_kpis_data.csv'
                                if os.path.exists(sfn):
                                    sdf = pd.read_csv(sfn)
                                    if 'month' in sdf.columns:
                                        months = sorted(sdf['month'].dropna().unique())
                                        if len(months) >= 2:
                                            current = months[-1]
                                            previous = months[-2]
                                            for k in kpis:
                                                if 'carbon' in k:
                                                    col = 'total_carbon_footprint_tco2e' if 'total_carbon_footprint_tco2e' in sdf.columns else None
                                                else:
                                                    col = None
                                                if col:
                                                    cur_val = float(sdf[sdf['month'] == current][col].fillna(0).sum())
                                                    prev_val = float(sdf[sdf['month'] == previous][col].fillna(0).sum())
                                                    abs_delta = cur_val - prev_val
                                                    pct = (abs_delta / prev_val * 100) if prev_val else None
                                                    deltas[k] = { 'current': cur_val, 'previous': prev_val, 'delta': abs_delta, 'delta_pct': pct, 'current_period': current, 'previous_period': previous }
                                                else:
                                                    deltas[k] = { 'error': 'KPI not available in summary data for ' + k }
                                        else:
                                            for k in kpis:
                                                deltas[k] = { 'error': 'Not enough time periods in summary data' }
                                else:
                                    for k in kpis:
                                        deltas[k] = { 'error': 'No suitable data files found to compute deltas' }
                        else:
                            for k in kpis:
                                deltas[k] = { 'error': 'No data file available' }
                    except Exception as e:
                        logger.exception('Error computing deltas')
                        for k in kpis:
                            deltas[k] = { 'error': str(e) }

                    # also include the filters that were used so frontend can apply them if desired
                    action_result = { 'type': 'deltas', 'payload': deltas, 'filters': { 'region': region, 'timePeriod': comparison } }

                elif action == 'summarize_section':
                    params = metrics.get('params') or {}
                    sect = params.get('section') or section
                    if sect == 'valuechain' and os.path.exists('scope3_value_chain_data.csv'):
                        df = pd.read_csv('scope3_value_chain_data.csv')
                        total_emissions = float(df['supplier_emissions_tco2e'].fillna(0).sum()) if 'supplier_emissions_tco2e' in df.columns else 0
                        unique_suppliers = int(df['supplier_name'].nunique()) if 'supplier_name' in df.columns else 0
                        action_result = { 'type': 'summary', 'payload': { 'total_emissions_tco2e': total_emissions, 'unique_suppliers': unique_suppliers } }
                    else:
                        action_result = { 'type': 'summary', 'payload': {} }

                else:
                    action_result = { 'type': 'unknown', 'payload': { 'message': 'Action not supported' } }
            except Exception as e:
                logger.exception('Error executing action')
                action_result = { 'type': 'error', 'payload': { 'message': str(e) } }

        # After action handling, still call Gemini for textual insights if desired by client
        insights = None
        try:
            # If caller asked explicitly not to call external LLM, they can pass metrics.skipLLM = true
            skip_llm = False
            if isinstance(request.get_json().get('metrics'), dict):
                skip_llm = request.get_json().get('metrics', {}).get('skipLLM', False)
            if not skip_llm:
                insights = get_ai_insights(section_data, section)
        except Exception as e:
            logger.exception('Error generating LLM insights')

        response_payload = {}
        if insights:
            response_payload['insights'] = insights
        if action_result is not None:
            response_payload['action_result'] = action_result

        if not response_payload:
            logger.error("No insights or action result generated")
            return jsonify({"error": "Failed to generate insights or action result"}), 500

        return jsonify(response_payload)

    except Exception as e:
        logger.exception("Error generating insights")
        return jsonify({"error": str(e)}), 500

@app.route('/api/data', methods=['GET'])
def get_dashboard_data():
    try:
        # Load data from CSV files
        summary_kpis = pd.read_csv('summary_kpis_data.csv').to_dict(orient='records')
        datacenters = pd.read_csv('datacenter_infrastructure_data.csv').to_dict(orient='records')
        cloud_finops = pd.read_csv('cloud_finops_data.csv').to_dict(orient='records')
        digital_workplace = pd.read_csv('digital_workplace_data.csv').to_dict(orient='records')
        applications = pd.read_csv('application_optimization_data.csv').to_dict(orient='records')

        # Load data from JSON file
        with open('sustainability_dashboard_data.json', 'r') as json_file:
            sustainability_data = json.load(json_file)

        # Combine all data into a single response
        data = {
            'summary_kpis': summary_kpis,
            'datacenters': datacenters,
            'cloud_finops': cloud_finops,
            'digital_workplace': digital_workplace,
            'applications': applications,
            'sustainability_data': sustainability_data
        }

        return jsonify(data)

    except Exception as e:
        logger.exception("Error loading dashboard data")
        return jsonify({'error': str(e)}), 500

@app.route('/api/summary', methods=['GET'])
def get_summary_data():
    try:
        summary_data = pd.read_csv('summary_kpis_data.csv')
        # Transform data to include labels and values
        transformed_data = {
            'labels': summary_data['month'].tolist(),
            'values': summary_data['total_carbon_footprint_tco2e'].tolist()
        }
        return jsonify(transformed_data)
    except Exception as e:
        logger.error(f"Error fetching summary data: {e}")
        return jsonify({'error': 'Failed to fetch summary data'}), 500

@app.route('/api/datacenter', methods=['GET'])
def get_datacenter_data():
    try:
        datacenter_data = pd.read_csv('datacenter_infrastructure_data.csv').to_dict(orient='records')
        return jsonify(datacenter_data)
    except Exception as e:
        logger.error(f"Error fetching datacenter data: {e}")
        return jsonify({'error': 'Failed to fetch datacenter data'}), 500

@app.route('/api/cloud', methods=['GET'])
def get_cloud_data():
    try:
        # Example transformation to match expected format
        cloud_data = {
            'cloud_providers': {
                'aws': {'emissions_share_pct': 40},
                'azure': {'emissions_share_pct': 35},
                'gcp': {'emissions_share_pct': 25}
            }
        }
        return jsonify(cloud_data)
    except Exception as e:
        logger.error(f"Error fetching cloud data: {e}")
        return jsonify({'error': 'Failed to fetch cloud data'}), 500

@app.route('/api/workplace', methods=['GET'])
def get_workplace_data():
    try:
        workplace_data = pd.read_csv('digital_workplace_data.csv').to_dict(orient='records')
        return jsonify(workplace_data)
    except Exception as e:
        logger.error(f"Error fetching workplace data: {e}")
        return jsonify({'error': 'Failed to fetch workplace data'}), 500

@app.route('/api/applications', methods=['GET'])
def get_applications_data():
    try:
        # Read the CSV file
        df = pd.read_csv('application_optimization_data.csv')

        # Group by app_name and aggregate relevant columns
        grouped_data = df.groupby('app_name').agg({
            'sci_gco2e_per_request': 'mean',
            'cpu_utilization_pct': 'mean',
            'monthly_cost_usd': 'sum',
            'monthly_emissions_tco2e': 'sum'
        }).reset_index()

        # Convert the grouped data to a dictionary
        applications_data = grouped_data.to_dict(orient='records')
        return jsonify(applications_data)
    except Exception as e:
        logger.error(f"Error fetching applications data: {e}")
        return jsonify({'error': 'Failed to fetch applications data'}), 500

@app.route('/api/valuechain', methods=['GET'])
def get_valuechain_data():
    try:
        valuechain_data = pd.read_csv('scope3_value_chain_data.csv').to_dict(orient='records')
        return jsonify(valuechain_data)
    except Exception as e:
        logger.error(f"Error fetching value chain data: {e}")
        return jsonify({'error': 'Failed to fetch value chain data'}), 500
    

@app.route('/api/regional', methods=['GET'])
def get_regional_data():
    try:
        # Example data structure for regional emissions
        regional_data = {
            'labels': ['North America', 'Europe', 'APAC'],
            'values': [45.5, 52.3, 48.7]  # Replace with actual data if available
        }
        return jsonify(regional_data)
    except Exception as e:
        logger.error(f"Error fetching regional data: {e}")
        return jsonify({'error': 'Failed to fetch regional data'}), 500
    

@app.route('/api/progress', methods=['GET'])
def get_progress_data():
    try:
        # Example data structure for progress chart
        progress_data = {
            'labels': ['Progress', 'Remaining'],
            'values': [71, 29]  # Replace with actual data if available
        }
        return jsonify(progress_data)
    except Exception as e:
        logger.error(f"Error fetching progress data: {e}")
        return jsonify({'error': 'Failed to fetch progress data'}), 500
    

@app.route('/api/pue', methods=['GET'])
def get_pue_data():
    try:
        import csv
        from collections import defaultdict

        # Read data from datacenter_infrastructure_data.csv
        file_path = 'datacenter_infrastructure_data.csv'
        datacenter_energy = defaultdict(float)
        datacenter_pue = {}

        # Aggregate energy by datacenter_id
        with open(file_path, 'r') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                datacenter_id = row['datacenter_id']
                datacenter_energy[datacenter_id] += float(row['energy_kwh']) / 1000  # Convert kWh to MWh
                datacenter_pue[datacenter_id] = float(row['pue'])  # Assuming PUE is unique per datacenter

        pue_data = {
            'datacenter_id': list(datacenter_energy.keys()),
            'energy': list(datacenter_energy.values()),
            'pue': list(datacenter_pue.values())
        }
        return jsonify(pue_data)
    except Exception as e:
        logger.error(f"Error fetching PUE data: {e}")
        return jsonify({'error': 'Failed to fetch PUE data'}), 500

@app.route('/api/datacenter-comparison', methods=['GET'])
def get_datacenter_comparison_data():
    try:
        # Updated data structure to match the expected format
        comparison_data = {
            'datacenters': [
                {'datacenter_id': 'Datacenter 1', 'pue': 1.34},
                {'datacenter_id': 'Datacenter 2', 'pue': 1.45},
                {'datacenter_id': 'Datacenter 3', 'pue': 1.29}
            ]
        }
        return jsonify(comparison_data)
    except Exception as e:
        logger.error(f"Error fetching datacenter comparison data: {e}")
        return jsonify({'error': 'Failed to fetch datacenter comparison data'}), 500

@app.route('/api/datacenter-table', methods=['GET'])
def get_datacenter_table_data():
    try:
        import csv
        from collections import defaultdict

        # Read data from datacenter_infrastructure_data.csv
        file_path = 'datacenter_infrastructure_data.csv'
        datacenter_data = {}

        # Aggregate data by datacenter_id
        with open(file_path, 'r') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                datacenter_id = row['datacenter_id']
                if datacenter_id not in datacenter_data:
                    datacenter_data[datacenter_id] = {
                        'Datacenter': datacenter_id,
                        'Region': row['region'],
                        'PUE': float(row['pue']),
                        'Energy (kWh)': float(row['energy_kwh']),
                        'Carbon (tCO₂e)': float(row['carbon_tco2e']),
                        'Renewable %': float(row['renewable_pct']),
                        'Idle %': float(row['idle_capacity_pct']),
                        'Status': 'Good' if float(row['pue']) <= 1.3 else 'Average' if float(row['pue']) <= 1.4 else 'Poor'
                    }
                else:
                    # Aggregate energy and carbon emissions
                    datacenter_data[datacenter_id]['Energy (kWh)'] += float(row['energy_kwh'])
                    datacenter_data[datacenter_id]['Carbon (tCO₂e)'] += float(row['carbon_tco2e'])

        # Convert aggregated data to a list with correct column order
        table_data = [
            {
                'Datacenter': data['Datacenter'],
                'Region': data['Region'],
                'PUE': data['PUE'],
                'Energy (kWh)': data['Energy (kWh)'],
                'Carbon (tCO₂e)': data['Carbon (tCO₂e)'],
                'Renewable %': data['Renewable %'],
                'Idle %': data['Idle %'],
                'Status': data['Status']
            }
            for data in datacenter_data.values()
        ]
        return jsonify(table_data)
    except Exception as e:
        logger.error(f"Error fetching datacenter table data: {e}")
        return jsonify({'error': 'Failed to fetch datacenter table data'}), 500
    

@app.route('/api/sci-benchmark', methods=['GET'])
def get_sci_benchmark_data():
    try:
        # Example data for SCI Benchmark
        sci_data = {
            'labels': ['AWS', 'Azure', 'GCP', 'IBM', 'Oracle'],
            'values': [0.22, 0.25, 0.18, 0.30, 0.28]
        }
        return jsonify(sci_data)
    except Exception as e:
        logger.error(f"Error fetching SCI Benchmark data: {e}")
        return jsonify({'error': 'Failed to fetch SCI Benchmark data'}), 500

@app.route('/api/department', methods=['GET'])
def get_department_data():
    try:
        # Example data for Department Emissions
        department_data = {
            'labels': ['IT', 'HR', 'Finance', 'Sales', 'Engineering'],
            'values': [120, 80, 150, 200, 170]
        }
        return jsonify(department_data)
    except Exception as e:
        logger.error(f"Error fetching Department data: {e}")
        return jsonify({'error': 'Failed to fetch Department data'}), 500

@app.route('/api/device', methods=['GET'])
def get_device_data():
    try:
        # Example data for Device Category Breakdown
        device_data = {
            'labels': ['Laptops', 'Desktops', 'Tablets', 'Smartphones', 'Others'],
            'values': [300, 150, 100, 200, 50]
        }
        return jsonify(device_data)
    except Exception as e:
        logger.error(f"Error fetching Device data: {e}")
        return jsonify({'error': 'Failed to fetch Device data'}), 500

if __name__ == "__main__":
    app.run(debug=True)
