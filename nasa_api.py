import math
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
# Cache duration: 30 minutes (conserves API quota & speeds up page loads)
CACHE_DURATION = timedelta(minutes=30)

AU_TO_KM = 149597870.7
DEFAULT_ALBEDO = 0.14  # Standard assumed geometric albedo for H -> diameter estimate


def _classify_visibility(diameter_km):
    if diameter_km > 1.0:
        return "Naked Eye"
    elif diameter_km >= 0.1:
        return "Telescope"
    return "Not Visible"


def _fetch_from_neows(now):
    """Primary source: NASA NeoWs feed API (uses NASA_API_KEY env var or DEMO_KEY)."""
    start_date_str = now.strftime('%Y-%m-%d')
    end_date_str = (now + timedelta(days=7)).strftime('%Y-%m-%d')
    api_key = os.environ.get('NASA_API_KEY', 'DEMO_KEY')

    url = "https://api.nasa.gov/neo/rest/v1/feed"
    params = {
        'start_date': start_date_str,
        'end_date': end_date_str,
        'api_key': api_key
    }

    response = requests.get(url, params=params, timeout=10)
    response.raise_for_status()
    raw_data = response.json()

    asteroids = []
    near_earth_objects = raw_data.get('near_earth_objects', {})

    for date, obj_list in near_earth_objects.items():
        for obj in obj_list:
            try:
                name = obj.get('name', 'Unknown')
                est_diam = obj.get('estimated_diameter', {}).get('kilometers', {})
                min_diam = est_diam.get('estimated_diameter_min', 0)
                max_diam = est_diam.get('estimated_diameter_max', 0)
                diameter_km = (min_diam + max_diam) / 2.0

                close_approach_list = obj.get('close_approach_data', [])
                if not close_approach_list:
                    continue

                approach = close_approach_list[0]
                approach_date = approach.get('close_approach_date', date)
                speed_kmh = float(approach.get('relative_velocity', {}).get('kilometers_per_hour', '0'))
                distance_km = float(approach.get('miss_distance', {}).get('kilometers', '0'))
                hazardous = obj.get('is_potentially_hazardous_asteroid', False)

                asteroids.append({
                    'name': name,
                    'date': approach_date,
                    'diameter_km': round(diameter_km, 4),
                    'speed_kmh': round(speed_kmh, 2),
                    'distance_km': round(distance_km, 2),
                    'hazardous': hazardous,
                    'visibility': _classify_visibility(diameter_km)
                })
            except Exception as parse_error:
                logger.error(f"Error parsing NeoWs asteroid object: {parse_error}")
                continue

    asteroids.sort(key=lambda x: x['distance_km'])
    return asteroids


def _fetch_from_jpl_cad():
    """Keyless fallback: official NASA JPL Close-Approach Data API (no API key needed)."""
    url = "https://ssd-api.jpl.nasa.gov/cad.api"
    params = {
        'dist-max': '0.5',   # ~75M km, comparable to NeoWs 7-day feed
        'date-min': 'now',
        'date-max': '+7',
        'sort': 'dist',
        'fullname': 'true',
        'diameter': 'true'
    }

    response = requests.get(url, params=params, timeout=12)
    response.raise_for_status()
    raw = response.json()

    fields = raw.get('fields', [])
    rows = raw.get('data', [])
    idx = {name: i for i, name in enumerate(fields)}

    asteroids = []
    for row in rows:
        try:
            fullname = (row[idx['fullname']] or '').strip() if 'fullname' in idx else ''
            des = (row[idx['des']] or '').strip() if 'des' in idx else 'Unknown'
            name = fullname or des

            cd_raw = row[idx['cd']] if 'cd' in idx else ''
            try:
                approach_date = datetime.strptime(cd_raw.split(' ')[0], '%Y-%b-%d').strftime('%Y-%m-%d')
            except Exception:
                approach_date = cd_raw.split(' ')[0] if cd_raw else 'Unknown'

            dist_au = float(row[idx['dist']])
            distance_km = dist_au * AU_TO_KM
            v_rel_kms = float(row[idx['v_rel']])
            speed_kmh = v_rel_kms * 3600.0

            diam_val = row[idx['diameter']] if 'diameter' in idx else None
            h_val = row[idx['h']] if 'h' in idx else None
            h_mag = float(h_val) if h_val is not None else None

            if diam_val is not None:
                diameter_km = float(diam_val)
            elif h_mag is not None:
                # Standard NASA/JPL magnitude-to-diameter approximation
                diameter_km = (1329.0 / math.sqrt(DEFAULT_ALBEDO)) * (10 ** (-0.2 * h_mag))
            else:
                diameter_km = 0.05

            # Standard NASA PHA criteria: MOID/dist <= 0.05 AU and H <= 22.0
            hazardous = bool(dist_au <= 0.05 and h_mag is not None and h_mag <= 22.0)

            asteroids.append({
                'name': name,
                'date': approach_date,
                'diameter_km': round(diameter_km, 4),
                'speed_kmh': round(speed_kmh, 2),
                'distance_km': round(distance_km, 2),
                'hazardous': hazardous,
                'visibility': _classify_visibility(diameter_km)
            })
        except Exception as parse_error:
            logger.error(f"Error parsing JPL CAD asteroid row: {parse_error}")
            continue

    asteroids.sort(key=lambda x: x['distance_km'])
    return asteroids


def fetch_asteroids(force_refresh=False):
    """
    Fetches live near-Earth asteroid data.
    Uses NASA NeoWs first; automatically falls back to NASA JPL's keyless
    Close-Approach Data API if NeoWs hits rate limits (e.g. DEMO_KEY 429).
    """
    now = datetime.now()

    # Return cached data if valid
    if not force_refresh and _cache['data'] is not None and _cache['timestamp'] is not None:
        if now - _cache['timestamp'] < CACHE_DURATION:
            logger.info("Returning cached asteroid data.")
            return _cache['data']

    # 1. Try NASA NeoWs
    try:
        logger.info("Fetching fresh asteroid data from NASA NeoWs API...")
        asteroids = _fetch_from_neows(now)
        if asteroids:
            _cache['data'] = asteroids
            _cache['timestamp'] = now
            return asteroids
    except Exception as e:
        logger.warning(f"NASA NeoWs API failed ({e}). Falling back to NASA JPL CAD API...")

    # 2. Fall back to NASA JPL's keyless Close-Approach Data API
    try:
        asteroids = _fetch_from_jpl_cad()
        if asteroids:
            logger.info(f"Loaded {len(asteroids)} live asteroids from NASA JPL CAD API.")
            _cache['data'] = asteroids
            _cache['timestamp'] = now
            return asteroids
    except Exception as jpl_err:
        logger.error(f"NASA JPL CAD API failed: {jpl_err}")
        if _cache['data'] is not None:
            logger.warning("Both APIs failed. Returning stale cache as fallback.")
            return _cache['data']
        raise jpl_err

    if _cache['data'] is not None:
        return _cache['data']
    raise RuntimeError("Unable to retrieve asteroid data from NASA APIs.")
