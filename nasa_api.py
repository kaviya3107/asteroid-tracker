import os
import requests
from datetime import datetime, timedelta
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Simple in-memory cache
_cache = {
    'data': None,
    'timestamp': None
}
# Cache duration: 10 minutes
CACHE_DURATION = timedelta(minutes=10)

def fetch_asteroids(force_refresh=False):
    """
    Fetches asteroid data from the NASA NeoWs API.
    Uses in-memory caching to stay within DEMO_KEY limits (30 requests/hour).
    """
    now = datetime.now()
    
    # Return cached data if valid
    if not force_refresh and _cache['data'] is not None and _cache['timestamp'] is not None:
        if now - _cache['timestamp'] < CACHE_DURATION:
            logger.info("Returning cached asteroid data.")
            return _cache['data']

    logger.info("Fetching fresh asteroid data from NASA API...")
    
    # Calculate today and 7 days ahead
    start_date_str = now.strftime('%Y-%m-%d')
    end_date_str = (now + timedelta(days=7)).strftime('%Y-%m-%d')
    
    api_key = os.environ.get('NASA_API_KEY', 'DEMO_KEY')
    url = "https://api.nasa.gov/neo/rest/v1/feed"
    params = {
        'start_date': start_date_str,
        'end_date': end_date_str,
        'api_key': api_key
    }
    
    try:
        response = requests.get(url, params=params, timeout=10)
        response.raise_for_status()
        raw_data = response.json()
    except Exception as e:
        logger.error(f"Error fetching data from NASA NeoWs API: {e}")
        # If API fails but we have stale cache, return stale cache as fallback
        if _cache['data'] is not None:
            logger.warning("NASA API failed. Returning stale cache as fallback.")
            return _cache['data']
        raise e

    asteroids = []
    near_earth_objects = raw_data.get('near_earth_objects', {})
    
    for date, obj_list in near_earth_objects.items():
        for obj in obj_list:
            try:
                name = obj.get('name', 'Unknown')
                
                # Estimated diameter in km (average of min and max)
                est_diam = obj.get('estimated_diameter', {}).get('kilometers', {})
                min_diam = est_diam.get('estimated_diameter_min', 0)
                max_diam = est_diam.get('estimated_diameter_max', 0)
                diameter_km = (min_diam + max_diam) / 2.0
                
                # Get close approach details
                close_approach_list = obj.get('close_approach_data', [])
                if not close_approach_list:
                    continue
                
                approach = close_approach_list[0]
                approach_date = approach.get('close_approach_date', date)
                
                # Velocity (km/h)
                speed_str = approach.get('relative_velocity', {}).get('kilometers_per_hour', '0')
                speed_kmh = float(speed_str)
                
                # Miss distance (km)
                distance_str = approach.get('miss_distance', {}).get('kilometers', '0')
                distance_km = float(distance_str)
                
                # Hazardous status
                hazardous = obj.get('is_potentially_hazardous_asteroid', False)
                
                # Determine visibility based on diameter
                if diameter_km > 1.0:
                    visibility = "Naked Eye"
                elif diameter_km >= 0.1:
                    visibility = "Telescope"
                else:
                    visibility = "Not Visible"
                
                asteroids.append({
                    'name': name,
                    'date': approach_date,
                    'diameter_km': round(diameter_km, 4),
                    'speed_kmh': round(speed_kmh, 2),
                    'distance_km': round(distance_km, 2),
                    'hazardous': hazardous,
                    'visibility': visibility
                })
            except Exception as parse_error:
                logger.error(f"Error parsing asteroid object: {parse_error}")
                continue

    # Sort asteroids by distance (closest first)
    asteroids.sort(key=lambda x: x['distance_km'])
    
    # Update cache
    _cache['data'] = asteroids
    _cache['timestamp'] = now
    
    return asteroids
