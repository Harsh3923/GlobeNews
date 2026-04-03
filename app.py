"""
GlobeNews Flask server.
Endpoints:
  GET  /                         → serve index.html
  POST /api/geocode/search       → forward geocode a place name
  POST /api/geocode/reverse      → reverse geocode lat/lng
  POST /api/news                 → fan-out news query
"""

import sys
import os

# Make tools/ importable
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "tools"))

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv

from geocode_utils import forward_geocode, reverse_geocode
from fetch_news import fan_out
from build_query import build_query

load_dotenv()

app = Flask(__name__, static_folder="static", static_url_path="/static")
CORS(app)


# ── Static pages ──────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory("static", "index.html")


# ── Geocoding endpoints ───────────────────────────────────────────────────────

@app.route("/api/geocode/search", methods=["POST"])
def geocode_search():
    """Forward geocode a text query."""
    body = request.get_json(force=True) or {}
    q = (body.get("q") or "").strip()
    if not q:
        return jsonify({"error": "Missing query parameter 'q'"}), 400

    result = forward_geocode(q)
    if not result:
        return jsonify({"error": f"Could not geocode '{q}'"}), 404

    return jsonify(result)


@app.route("/api/geocode/reverse", methods=["POST"])
def geocode_reverse():
    """Reverse geocode lat/lng to a location hierarchy."""
    body = request.get_json(force=True) or {}
    try:
        lat = float(body["lat"])
        lng = float(body["lng"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "Missing or invalid 'lat'/'lng'"}), 400

    hierarchy = reverse_geocode(lat, lng)
    if not hierarchy:
        return jsonify({"error": "Reverse geocode failed"}), 500

    return jsonify(hierarchy)


# ── News endpoint ─────────────────────────────────────────────────────────────

@app.route("/api/news", methods=["POST"])
def news():
    """Fan-out news query to all configured sources."""
    body = request.get_json(force=True) or {}

    hierarchy = body.get("hierarchy")
    zoom_level = body.get("zoom_level", "city")

    # Support both pre-built query and hierarchy dict
    if hierarchy:
        location, country_code = build_query(hierarchy, zoom_level)
    else:
        location = (body.get("location") or "").strip()
        country_code = (body.get("country_code") or "").strip()

    if not location:
        return jsonify([])

    articles = fan_out(location, country_code, zoom_level)
    return jsonify(articles)


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    app.run(debug=True, port=5000)
