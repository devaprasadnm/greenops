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
        insights = get_ai_insights(section_data, section)
        
        if not insights:
            logger.error("No insights generated")
            return jsonify({"error": "Failed to generate insights"}), 500

        return jsonify({"insights": insights})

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


# ------------------ Agent endpoints (safe, sandboxed) ------------------
@app.route('/api/agent/list', methods=['GET'])
def list_agent_actions():
    try:
        actions = [
            {"id": "export_csv", "title": "Export Combined CSV", "description": "Export combined dashboard datasets as CSV."},
            {"id": "create_draft_ticket", "title": "Create Draft Ticket", "description": "Create a draft remediation ticket (local draft, no external side-effects)."}
        ]
        return jsonify({"actions": actions})
    except Exception as e:
        logger.exception('Error listing agent actions')
        return jsonify({'error': str(e)}), 500


@app.route('/api/agent/execute', methods=['POST'])
def execute_agent_action():
    try:
        if not request.is_json:
            return jsonify({'error': 'Request must be JSON'}), 400
        payload = request.get_json()
        action = payload.get('action')
        params = payload.get('params') or {}

        logger.info(f'Agent execute action: {action} params: {params}')

        if action == 'export_csv':
            try:
                summary = pd.read_csv('summary_kpis_data.csv')
                datacenters = pd.read_csv('datacenter_infrastructure_data.csv')
                cloud = pd.read_csv('cloud_finops_data.csv')
                workplace = pd.read_csv('digital_workplace_data.csv')
                applications = pd.read_csv('application_optimization_data.csv')

                parts = []
                parts.append('\n"SUMMARY_KPIS"\n' + summary.to_csv(index=False))
                parts.append('\n"DATACENTERS"\n' + datacenters.to_csv(index=False))
                parts.append('\n"CLOUD_FINOPS"\n' + cloud.to_csv(index=False))
                parts.append('\n"DIGITAL_WORKPLACE"\n' + workplace.to_csv(index=False))
                parts.append('\n"APPLICATIONS"\n' + applications.to_csv(index=False))

                csv_text = '\n'.join(parts)
                return jsonify({'result': 'ok', 'csv': csv_text})
            except Exception as e:
                logger.exception('Error exporting CSV')
                return jsonify({'error': str(e)}), 500

        elif action == 'create_draft_ticket':
            try:
                title = params.get('title') or params.get('subject') or 'Draft remediation ticket'
                body = params.get('body') or params.get('description') or ''
                section = params.get('section') or 'general'

                ticket = {
                    'id': int(pd.Timestamp.now().timestamp()),
                    'title': title,
                    'body': body,
                    'section': section,
                    'status': 'draft'
                }
                tickets_file = 'agent_tickets.json'
                try:
                    if os.path.exists(tickets_file):
                        with open(tickets_file, 'r', encoding='utf-8') as f:
                            existing = json.load(f)
                    else:
                        existing = []
                except Exception:
                    existing = []

                existing.append(ticket)
                with open(tickets_file, 'w', encoding='utf-8') as f:
                    json.dump(existing, f, indent=2)

                return jsonify({'result': 'ok', 'ticket': ticket})
            except Exception as e:
                logger.exception('Error creating draft ticket')
                return jsonify({'error': str(e)}), 500

        else:
            return jsonify({'error': f'Unknown action {action}'}), 400

    except Exception as e:
        logger.exception('Unhandled error executing agent action')
        return jsonify({'error': str(e)}), 500

if __name__ == "__main__":
    app.run(debug=True)
