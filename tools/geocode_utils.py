"""
Geocoding utilities using Nominatim (free) with optional Google Maps fallback.
Nominatim policy: User-Agent required, max 1 req/sec.
"""

import os
import httpx
from urllib.parse import urlencode

NOMINATIM_BASE = "https://nominatim.openstreetmap.org"
HEADERS = {"User-Agent": "GlobeNews/1.0 (contact@globenews.app)"}

# ISO alpha-2 → continent name
COUNTRY_TO_CONTINENT = {
    "AF": "Asia", "AX": "Europe", "AL": "Europe", "DZ": "Africa",
    "AS": "Oceania", "AD": "Europe", "AO": "Africa", "AI": "North America",
    "AQ": "Antarctica", "AG": "North America", "AR": "South America",
    "AM": "Asia", "AW": "North America", "AU": "Oceania", "AT": "Europe",
    "AZ": "Asia", "BS": "North America", "BH": "Asia", "BD": "Asia",
    "BB": "North America", "BY": "Europe", "BE": "Europe", "BZ": "North America",
    "BJ": "Africa", "BM": "North America", "BT": "Asia", "BO": "South America",
    "BQ": "North America", "BA": "Europe", "BW": "Africa", "BV": "Antarctica",
    "BR": "South America", "IO": "Asia", "BN": "Asia", "BG": "Europe",
    "BF": "Africa", "BI": "Africa", "CV": "Africa", "KH": "Asia",
    "CM": "Africa", "CA": "North America", "KY": "North America", "CF": "Africa",
    "TD": "Africa", "CL": "South America", "CN": "Asia", "CX": "Asia",
    "CC": "Asia", "CO": "South America", "KM": "Africa", "CG": "Africa",
    "CD": "Africa", "CK": "Oceania", "CR": "North America", "CI": "Africa",
    "HR": "Europe", "CU": "North America", "CW": "North America", "CY": "Asia",
    "CZ": "Europe", "DK": "Europe", "DJ": "Africa", "DM": "North America",
    "DO": "North America", "EC": "South America", "EG": "Africa", "SV": "North America",
    "GQ": "Africa", "ER": "Africa", "EE": "Europe", "SZ": "Africa",
    "ET": "Africa", "FK": "South America", "FO": "Europe", "FJ": "Oceania",
    "FI": "Europe", "FR": "Europe", "GF": "South America", "PF": "Oceania",
    "TF": "Antarctica", "GA": "Africa", "GM": "Africa", "GE": "Asia",
    "DE": "Europe", "GH": "Africa", "GI": "Europe", "GR": "Europe",
    "GL": "North America", "GD": "North America", "GP": "North America",
    "GU": "Oceania", "GT": "North America", "GG": "Europe", "GN": "Africa",
    "GW": "Africa", "GY": "South America", "HT": "North America", "HM": "Antarctica",
    "VA": "Europe", "HN": "North America", "HK": "Asia", "HU": "Europe",
    "IS": "Europe", "IN": "Asia", "ID": "Asia", "IR": "Asia", "IQ": "Asia",
    "IE": "Europe", "IM": "Europe", "IL": "Asia", "IT": "Europe", "JM": "North America",
    "JP": "Asia", "JE": "Europe", "JO": "Asia", "KZ": "Asia", "KE": "Africa",
    "KI": "Oceania", "KP": "Asia", "KR": "Asia", "KW": "Asia", "KG": "Asia",
    "LA": "Asia", "LV": "Europe", "LB": "Asia", "LS": "Africa", "LR": "Africa",
    "LY": "Africa", "LI": "Europe", "LT": "Europe", "LU": "Europe", "MO": "Asia",
    "MG": "Africa", "MW": "Africa", "MY": "Asia", "MV": "Asia", "ML": "Africa",
    "MT": "Europe", "MH": "Oceania", "MQ": "North America", "MR": "Africa",
    "MU": "Africa", "YT": "Africa", "MX": "North America", "FM": "Oceania",
    "MD": "Europe", "MC": "Europe", "MN": "Asia", "ME": "Europe", "MS": "North America",
    "MA": "Africa", "MZ": "Africa", "MM": "Asia", "NA": "Africa", "NR": "Oceania",
    "NP": "Asia", "NL": "Europe", "NC": "Oceania", "NZ": "Oceania",
    "NI": "North America", "NE": "Africa", "NG": "Africa", "NU": "Oceania",
    "NF": "Oceania", "MK": "Europe", "MP": "Oceania", "NO": "Europe",
    "OM": "Asia", "PK": "Asia", "PW": "Oceania", "PS": "Asia", "PA": "North America",
    "PG": "Oceania", "PY": "South America", "PE": "South America", "PH": "Asia",
    "PN": "Oceania", "PL": "Europe", "PT": "Europe", "PR": "North America",
    "QA": "Asia", "RE": "Africa", "RO": "Europe", "RU": "Europe", "RW": "Africa",
    "BL": "North America", "SH": "Africa", "KN": "North America", "LC": "North America",
    "MF": "North America", "PM": "North America", "VC": "North America",
    "WS": "Oceania", "SM": "Europe", "ST": "Africa", "SA": "Asia", "SN": "Africa",
    "RS": "Europe", "SC": "Africa", "SL": "Africa", "SG": "Asia", "SX": "North America",
    "SK": "Europe", "SI": "Europe", "SB": "Oceania", "SO": "Africa",
    "ZA": "Africa", "GS": "Antarctica", "SS": "Africa", "ES": "Europe",
    "LK": "Asia", "SD": "Africa", "SR": "South America", "SJ": "Europe",
    "SE": "Europe", "CH": "Europe", "SY": "Asia", "TW": "Asia", "TJ": "Asia",
    "TZ": "Africa", "TH": "Asia", "TL": "Asia", "TG": "Africa", "TK": "Oceania",
    "TO": "Oceania", "TT": "North America", "TN": "Africa", "TR": "Asia",
    "TM": "Asia", "TC": "North America", "TV": "Oceania", "UG": "Africa",
    "UA": "Europe", "AE": "Asia", "GB": "Europe", "US": "North America",
    "UM": "Oceania", "UY": "South America", "UZ": "Asia", "VU": "Oceania",
    "VE": "South America", "VN": "Asia", "VG": "North America", "VI": "North America",
    "WF": "Oceania", "EH": "Africa", "YE": "Asia", "ZM": "Africa", "ZW": "Africa",
}


def extract_hierarchy(address: dict) -> dict:
    """Convert a Nominatim address dict into a 5-level geographic hierarchy."""
    country_code = address.get("country_code", "").upper()
    return {
        "neighborhood": (
            address.get("suburb")
            or address.get("neighbourhood")
            or address.get("quarter")
            or address.get("hamlet")
            or address.get("city_district")
        ),
        "city": (
            address.get("city")
            or address.get("town")
            or address.get("village")
            or address.get("municipality")
            or address.get("borough")
            or address.get("county")          # fallback for rural/county areas
            or address.get("city_district")
            or address.get("district")
        ),
        "state": (
            address.get("state")
            or address.get("region")
            or address.get("province")
            or address.get("state_district")
        ),
        "country": address.get("country"),
        "country_code": country_code,
        "continent": COUNTRY_TO_CONTINENT.get(country_code, "World"),
    }


def forward_geocode(q: str) -> dict | None:
    """
    Forward geocode a place name string.
    Returns { lat, lng, display_name, hierarchy } or None on failure.
    """
    params = urlencode({
        "q": q,
        "format": "jsonv2",
        "addressdetails": 1,
        "limit": 1,
    })
    url = f"{NOMINATIM_BASE}/search?{params}"

    with httpx.Client(headers=HEADERS, timeout=10) as client:
        try:
            resp = client.get(url)
            resp.raise_for_status()
            results = resp.json()
        except Exception:
            results = []

        if not results:
            # Google Maps fallback
            google_key = os.getenv("GOOGLE_MAPS_API_KEY")
            if google_key:
                return _google_forward_geocode(client, q, google_key)
            return None

        r = results[0]
        address = r.get("address", {})
        return {
            "lat": float(r["lat"]),
            "lng": float(r["lon"]),
            "display_name": r.get("display_name", q),
            "hierarchy": extract_hierarchy(address),
        }


def _google_forward_geocode(client: httpx.Client, q: str, key: str) -> dict | None:
    """Google Maps Geocoding API fallback."""
    params = urlencode({"address": q, "key": key})
    url = f"https://maps.googleapis.com/maps/api/geocode/json?{params}"
    try:
        resp = client.get(url)
        resp.raise_for_status()
        data = resp.json()
        if data.get("status") != "OK" or not data.get("results"):
            return None
        r = data["results"][0]
        loc = r["geometry"]["location"]
        # Build a minimal address dict from Google's component types
        components = r.get("address_components", [])
        address = _parse_google_components(components)
        return {
            "lat": loc["lat"],
            "lng": loc["lng"],
            "display_name": r.get("formatted_address", q),
            "hierarchy": extract_hierarchy(address),
        }
    except Exception:
        return None


def _parse_google_components(components: list) -> dict:
    """Map Google address components to a Nominatim-style address dict."""
    address = {}
    type_map = {
        "neighborhood": "suburb",
        "sublocality": "suburb",
        "locality": "city",
        "administrative_area_level_2": "county",
        "administrative_area_level_1": "state",
        "country": "country",
        "postal_code": "postcode",
    }
    country_code = ""
    for component in components:
        for t in component.get("types", []):
            if t in type_map:
                address[type_map[t]] = component["long_name"]
            if t == "country":
                country_code = component.get("short_name", "")
    address["country_code"] = country_code.lower()
    return address


def reverse_geocode(lat: float, lng: float) -> dict | None:
    """
    Reverse geocode lat/lng to a location hierarchy.
    Returns hierarchy dict or None on failure.
    """
    params = urlencode({
        "lat": lat,
        "lon": lng,
        "format": "jsonv2",
        "addressdetails": 1,
        "zoom": 10,
    })
    url = f"{NOMINATIM_BASE}/reverse?{params}"

    with httpx.Client(headers=HEADERS, timeout=10) as client:
        try:
            resp = client.get(url)
            resp.raise_for_status()
            data = resp.json()
        except Exception:
            return None

        if "error" in data:
            # Ocean or uninhabited area — try coarser zoom
            params_coarse = urlencode({
                "lat": lat, "lon": lng,
                "format": "jsonv2", "addressdetails": 1, "zoom": 3,
            })
            try:
                resp2 = client.get(f"{NOMINATIM_BASE}/reverse?{params_coarse}")
                data = resp2.json()
                if "error" in data:
                    return {"neighborhood": None, "city": None, "state": None,
                            "country": None, "country_code": "", "continent": "Ocean"}
            except Exception:
                return None

        address = data.get("address", {})
        return extract_hierarchy(address)
