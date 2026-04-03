"""
Build news API query strings from a location hierarchy and zoom level.
"""

ZOOM_LEVELS = ["neighborhood", "city", "state", "country", "continent"]


def build_query(hierarchy: dict, zoom_level: str) -> tuple[str, str]:
    """
    Given a location hierarchy and zoom level, return (query_string, country_code).
    Falls back to the next coarser level if the requested level is None.

    Args:
        hierarchy: dict with keys neighborhood, city, state, country, country_code, continent
        zoom_level: one of "neighborhood", "city", "state", "country", "continent"

    Returns:
        (query_string, country_code) tuple
    """
    if not hierarchy:
        return ("", "")

    level_idx = ZOOM_LEVELS.index(zoom_level) if zoom_level in ZOOM_LEVELS else 1

    # For neighborhood, combine with city for better results
    if zoom_level == "neighborhood":
        neighborhood = hierarchy.get("neighborhood")
        city = hierarchy.get("city")
        if neighborhood and city:
            return (f"{neighborhood}, {city}", hierarchy.get("country_code", ""))
        elif neighborhood:
            return (neighborhood, hierarchy.get("country_code", ""))
        # fall through to city

    # Walk from requested level to coarser levels until we find a non-None value
    for idx in range(level_idx if zoom_level != "neighborhood" else 1, len(ZOOM_LEVELS)):
        level = ZOOM_LEVELS[idx]
        value = hierarchy.get(level)
        if value:
            country_code = hierarchy.get("country_code", "") if level != "continent" else ""
            return (value, country_code)

    return ("World", "")
